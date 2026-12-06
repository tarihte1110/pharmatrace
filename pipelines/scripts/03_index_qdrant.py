import argparse
import json
import time
import uuid
from pathlib import Path
from fastembed import SparseTextEmbedding, TextEmbedding
from qdrant_client import QdrantClient, models
from rich.console import Console
from rich.progress import Progress, SpinnerColumn, TextColumn, BarColumn, TimeElapsedColumn

console = Console()

BASE_DIR = Path(__file__).resolve().parent.parent
CHUNKS_PATH = BASE_DIR / "data" / "processed" / "all_chunks.json"

QDRANT_URL = "http://localhost:6333"
COLLECTION_NAME = "pharmatrace_prospectus"
DENSE_MODEL_NAME = "intfloat/multilingual-e5-large"
SPARSE_MODEL_NAME = "Qdrant/bm25"
BATCH_SIZE = 32


def ensure_collection(client: QdrantClient, dense_dim: int) -> None:
    if not client.collection_exists(COLLECTION_NAME):
        client.create_collection(
            collection_name=COLLECTION_NAME,
            vectors_config={
                "dense": models.VectorParams(
                    size=dense_dim,
                    distance=models.Distance.COSINE,
                )
            },
            sparse_vectors_config={
                "sparse": models.SparseVectorParams(
                    modifier=models.Modifier.IDF,
                )
            },
        )
        for field_name in ["ilac_adi", "etken_maddeler", "dokuman_tipi", "kategori"]:
            client.create_payload_index(
                collection_name=COLLECTION_NAME,
                field_name=field_name,
                field_schema=models.PayloadSchemaType.KEYWORD,
            )
        console.print(f"[green]Yeni Qdrant koleksiyonu oluşturuldu:[/green] {COLLECTION_NAME}")
    else:
        info = client.get_collection(COLLECTION_NAME)
        console.print(
            f"[cyan]Mevcut '{COLLECTION_NAME}' koleksiyonu bulundu (Kayıtlı nokta: {info.points_count}). "
            "Kaldığı yerden devam ediliyor...[/cyan]"
        )


def get_existing_ids(client: QdrantClient) -> set[str]:
    existing: set[str] = set()
    offset = None
    while True:
        records, offset = client.scroll(
            collection_name=COLLECTION_NAME,
            limit=2000,
            offset=offset,
            with_payload=False,
            with_vectors=False,
        )
        for rec in records:
            existing.add(str(rec.id))
        if offset is None:
            break
    return existing


def upsert_with_retry(client: QdrantClient, points: list[models.PointStruct], max_retries: int = 3) -> None:
    for attempt in range(1, max_retries + 1):
        try:
            client.upsert(collection_name=COLLECTION_NAME, points=points)
            return
        except Exception as exc:
            if attempt == max_retries:
                raise
            wait_s = attempt * 3
            console.print(f"[yellow]Qdrant upsert tekrar deneniyor ({attempt}/{max_retries}, {wait_s}s):[/yellow] {exc}")
            time.sleep(wait_s)


def run_indexing(batch_size: int = BATCH_SIZE) -> None:
    if not CHUNKS_PATH.exists():
        console.print("[red]Hata: all_chunks.json bulunamadı! Önce 02_parse_prospectus.py çalıştırın.[/red]")
        return

    chunks: list[dict] = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    console.rule(f"[bold cyan]PharmaTrace - {len(chunks)} Parçanın Qdrant Hybrid İndekslemesi[/bold cyan]")

    console.print(f"[cyan]Dense Embedding modeli yükleniyor:[/cyan] {DENSE_MODEL_NAME}")
    import torch
    from transformers import AutoModel, AutoTokenizer
    device = "cuda" if torch.cuda.is_available() else "cpu"
    tok = AutoTokenizer.from_pretrained(DENSE_MODEL_NAME)
    st_model = AutoModel.from_pretrained(DENSE_MODEL_NAME, torch_dtype=torch.float16 if device == "cuda" else torch.float32).to(device).eval()
    console.print(f"[green]Dense cihaz:[/green] {device}")

    class _Dense:
        @torch.no_grad()
        def embed(self, texts):
            enc = tok(list(texts), max_length=512, padding=True, truncation=True, return_tensors="pt").to(device)
            hid = st_model(**enc).last_hidden_state
            mask = enc["attention_mask"].unsqueeze(-1).to(hid.dtype)
            vec = (hid * mask).sum(1) / mask.sum(1)
            return torch.nn.functional.normalize(vec.float(), dim=-1).cpu().numpy()

    dense_model = _Dense()

    console.print(f"[cyan]Sparse (BM25) modeli yükleniyor:[/cyan] {SPARSE_MODEL_NAME}")
    sparse_model = SparseTextEmbedding(model_name=SPARSE_MODEL_NAME, threads=4)

    sample_vec = dense_model.embed(["passage: test"])[0]
    dense_dim = len(sample_vec)

    client = QdrantClient(url=QDRANT_URL, timeout=60)
    ensure_collection(client, dense_dim)

    existing_ids = get_existing_ids(client)
    pending_chunks = [
        item
        for item in chunks
        if str(uuid.uuid5(uuid.NAMESPACE_DNS, item["chunk_id"])) not in existing_ids
    ]

    if not pending_chunks:
        console.print("[bold green]Tüm parçalar zaten Qdrant'a indekslenmiş durumda![/bold green]")
        return

    console.print(f"[yellow]İşlenecek kalan parça sayısı:[/yellow] {len(pending_chunks)} / {len(chunks)}")

    total = len(pending_chunks)
    with Progress(
        SpinnerColumn(),
        TextColumn("[progress.description]{task.description}"),
        BarColumn(),
        TextColumn("[progress.percentage]{task.percentage:>3.0f}%"),
        TimeElapsedColumn(),
        console=console,
    ) as progress:
        task = progress.add_task("Vektörleştiriliyor ve Qdrant'a yazılıyor...", total=total)

        for start_idx in range(0, total, batch_size):
            batch = pending_chunks[start_idx : start_idx + batch_size]
            dense_texts = [f"passage: {item['text']}" for item in batch]
            sparse_texts = [item["text"] for item in batch]

            dense_embeddings = dense_model.embed(dense_texts)
            sparse_embeddings = list(sparse_model.embed(sparse_texts))

            points: list[models.PointStruct] = []
            for item, dense_vec, sparse_vec in zip(batch, dense_embeddings, sparse_embeddings):
                point_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, item["chunk_id"]))
                payload = {
                    "chunk_id": item["chunk_id"],
                    "text": item["text"],
                    "raw_text": item["raw_text"],
                    **item["metadata"],
                }
                points.append(
                    models.PointStruct(
                        id=point_id,
                        vector={
                            "dense": dense_vec.tolist(),
                            "sparse": models.SparseVector(
                                indices=sparse_vec.indices.tolist(),
                                values=sparse_vec.values.tolist(),
                            ),
                        },
                        payload=payload,
                    )
                )

            upsert_with_retry(client, points)
            progress.update(task, advance=len(batch))

    collection_info = client.get_collection(COLLECTION_NAME)
    console.rule(
        f"[bold green]İndeksleme Tamamlandı! Qdrant Toplam Nokta Sayısı: {collection_info.points_count}[/bold green]"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="all_chunks.json verisini Qdrant'a hybrid indeksler")
    parser.add_argument("--batch-size", type=int, default=BATCH_SIZE)
    args = parser.parse_args()
    run_indexing(batch_size=args.batch_size)