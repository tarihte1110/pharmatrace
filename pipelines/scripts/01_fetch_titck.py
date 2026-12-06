import argparse
import asyncio
import hashlib
import json
import os
import random
import re
import time
from pathlib import Path
import httpx
from playwright.async_api import Page, async_playwright
from rich.console import Console

console = Console()

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "raw"
MANIFEST_PATH = BASE_DIR / "data" / "manifest.json"
INGREDIENTS_PATH = BASE_DIR / "data" / "target_ingredients.json"
PW_TMP_DIR = BASE_DIR / ".tmp_playwright"

RAW_DIR.mkdir(parents=True, exist_ok=True)
PW_TMP_DIR.mkdir(parents=True, exist_ok=True)

TITCK_KUB_KT_URL = "https://www.titck.gov.tr/kubkt"
DEFAULT_MAX_BRANDS_PER_INGREDIENT = 25
DEFAULT_MAX_TOTAL_DRUGS = 3500
DEFAULT_SCAN_LIMIT_PER_PAGE = 100

HEADERS = {
    "User-Agent": "PharmaTrace-Research-Bot/1.0 (+https://github.com/tarihte1110/pharmatrace; Educational RAG Project)",
    "Accept": "application/pdf,text/html;q=0.9",
}

CATALOG_SEARCH_QUERIES = [
    "A", "B", "C", "Ç", "D", "E", "F", "G", "H", "I", "İ", "J", "K", "L", "M",
    "N", "O", "Ö", "P", "R", "S", "Ş", "T", "U", "Ü", "V", "Y", "Z",
    "AB", "AC", "AD", "AK", "AL", "AM", "AN", "AP", "AR", "AS", "AT", "AV", "AZ",
    "BA", "BE", "Bİ", "BO", "BR", "BU", "CA", "CE", "Cİ", "DA", "DE", "Dİ", "DO", "DU",
    "EF", "EK", "EL", "EM", "EN", "EP", "ER", "ES", "ET", "FA", "FE", "Fİ", "FL", "FO", "FU",
    "GA", "GE", "Gİ", "GL", "HA", "HE", "Hİ", "HO", "İB", "İL", "İM", "İN", "İR", "İS", "İT",
    "KA", "KE", "Kİ", "KL", "KO", "KR", "KU", "LA", "LE", "Lİ", "LO", "LU",
    "MA", "ME", "Mİ", "MO", "MU", "NA", "NE", "Nİ", "NO", "NU",
    "OK", "OL", "OM", "ON", "OP", "OR", "OS", "OT", "PA", "PE", "Pİ", "PO", "PR", "PS",
    "RA", "RE", "Rİ", "RO", "RU", "SA", "SE", "Sİ", "SO", "SP", "ST", "SU", "SÜ",
    "TA", "TE", "Tİ", "TO", "TR", "TU", "UL", "UR", "VA", "VE", "Vİ", "VO", "ZE", "Zİ", "ZO",
]


def load_json(path: Path, default: dict | list) -> dict | list:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def save_json(path: Path, data: dict | list) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def slugify(text: str) -> str:
    tr_map = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")
    text = text.translate(tr_map).lower()
    return re.sub(r"[^a-z0-9]+", "_", text).strip("_")


def clean_drug_title(raw_title: str) -> str:
    first_col = raw_title.split("\t")[0].split("\n")[0].strip()
    return re.sub(r"\s+", " ", first_col)


def normalize_drug_key(drug_title: str) -> str:
    return clean_drug_title(drug_title).casefold()


def build_doc_key(ilac_adi: str, doc_type: str, pdf_url: str, manifest: dict) -> str:
    """
    Mevcut manifest anahtarlarını korur; yalnızca 55 karakterlik kırpmadan dolayı
    farklı bir URL ile çakışan yeni kayıtlara kısa URL hash'i ekler.
    """
    base_key = f"{slugify(ilac_adi[:55])}_{doc_type.lower()}"
    existing = manifest.get(base_key)
    if not isinstance(existing, dict):
        return base_key

    if existing.get("source_url") == pdf_url:
        return base_key

    short_hash = hashlib.sha1(pdf_url.encode("utf-8")).hexdigest()[:6]
    return f"{slugify(ilac_adi[:48])}_{short_hash}_{doc_type.lower()}"


def score_drug_row(full_row_text: str, row_title: str, ingredient: str | None) -> int:
    """
    1. Etken madde filtresi verilmişse satırın bu maddeyi içerdiğini doğrular.
    2. Oral tablet/kapsül formlara öncelik verir, ancak şurup/ampul/krem/damla vb.
       formları tamamen elemek yerine sadece sıralamada geriye alır.
    """
    upper_row = full_row_text.upper()
    upper_title = row_title.upper()

    if ingredient:
        upper_ing = ingredient.upper()
        if upper_ing not in upper_row:
            return -100

    score = 50
    preferred = ["TABLET", "KAPSÜL", "KAPSUL", "DRAJE", "SAŞE", "SASE"]
    if any(p in upper_title for p in preferred):
        score += 20

    secondary = [
        "PEDİATRİK", "PEDIATRIK", "ŞURUP", "SURUP", "SÜSPANSİYON", "SUSPANSIYON",
        "AMPUL", "FLAKON", "ENJEKSİYON", "KREM", "JEL", "MERHEM", "DAMLA", "SPREY", "İNJEKSİYON",
    ]
    if any(sec in upper_title for sec in secondary):
        score -= 20

    return score


def resolve_category(
    etken_madde: str,
    ingredient_categories: dict[str, str],
    fallback: str = "Genel",
) -> str:
    upper_ing = etken_madde.upper()
    if upper_ing in ingredient_categories:
        return ingredient_categories[upper_ing]
    for known_ing, kat in ingredient_categories.items():
        if known_ing in upper_ing:
            return kat
    return fallback


async def download_pdf(
    client: httpx.AsyncClient,
    pdf_url: str,
    ilac_adi: str,
    etken_madde: str,
    kategori: str,
    doc_type: str,  # "KT" veya "KUB"
    manifest: dict,
    delay_min: float,
    delay_max: float,
) -> bool:
    doc_key = build_doc_key(ilac_adi, doc_type, pdf_url, manifest)

    if doc_key in manifest and isinstance(manifest[doc_key], dict):
        rel_path = manifest[doc_key].get("file_path")
        if rel_path and (BASE_DIR / rel_path).exists():
            return True

    await asyncio.sleep(random.uniform(delay_min, delay_max))

    try:
        resp = await client.get(pdf_url, headers=HEADERS, timeout=30.0, follow_redirects=True)
        resp.raise_for_status()

        if "pdf" not in resp.headers.get("Content-Type", "").lower():
            return False

        file_path = RAW_DIR / f"{doc_key}.pdf"
        file_path.write_bytes(resp.content)
        sha256_hash = hashlib.sha256(resp.content).hexdigest()

        manifest[doc_key] = {
            "ilac_adi": clean_drug_title(ilac_adi),
            "etken_madde": etken_madde,
            "kategori": kategori,
            "doc_type": doc_type,
            "source_url": pdf_url,
            "file_path": str(file_path.relative_to(BASE_DIR)),
            "sha256": sha256_hash,
            "size_kb": round(len(resp.content) / 1024, 1),
            "downloaded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        save_json(MANIFEST_PATH, manifest)
        console.print(f"  [green][+ {doc_type}][/green] {manifest[doc_key]['ilac_adi']} ({manifest[doc_key]['size_kb']} KB)")
        return True

    except Exception as exc:
        console.print(f"  [red][HATA {doc_type}][/red] {ilac_adi}: {exc}")
        return False


async def try_expand_page_length(page: Page) -> None:
    """DataTables sayfa boyutu seçicisi varsa en yüksek satır sayısını (örn. 100) seçer."""
    try:
        length_select = page.locator("select[name*='length'], .dataTables_length select, select.dt-input").first
        if await length_select.count() == 0:
            return
        options = await length_select.locator("option").all_inner_texts()
        numeric_vals = [int(opt.strip()) for opt in options if opt.strip().isdigit()]
        if numeric_vals:
            best = str(max(numeric_vals))
            await length_select.select_option(best)
            await asyncio.sleep(1.5)
    except Exception:
        pass


async def click_next_page(page: Page) -> bool:
    """DataTables 'Sonraki' düğmesi aktifse tıklar ve tablo değişimini bekler."""
    next_selectors = [
        "li.paginate_button.next:not(.disabled) a",
        "a.paginate_button.next:not(.disabled)",
        "button.dt-paging-button.next:not(.disabled)",
        "li.next:not(.disabled) a",
    ]
    rows = page.locator("table tbody tr")
    prev_first = ""
    if await rows.count() > 0:
        prev_first = (await rows.first.inner_text()).strip()

    for sel in next_selectors:
        btn = page.locator(sel).first
        if await btn.count() > 0 and await btn.is_visible():
            try:
                await btn.click()
                for _ in range(12):
                    await asyncio.sleep(0.35)
                    if await rows.count() > 0:
                        curr_first = (await rows.first.inner_text()).strip()
                        if curr_first and curr_first != prev_first:
                            return True
                return False
            except Exception:
                return False
    return False


async def collect_candidates_on_current_page(
    page: Page,
    ingredient_filter: str | None,
    scan_limit: int,
) -> list[tuple[int, str, str, str | None, str | None]]:
    rows = page.locator("table tbody tr")
    row_count = await rows.count()
    if row_count == 0:
        return []

    candidates: list[tuple[int, str, str, str | None, str | None]] = []
    for i in range(min(row_count, scan_limit)):
        row = rows.nth(i)
        raw_text = (await row.inner_text()).strip()
        if not raw_text or "kayıt bulunamadı" in raw_text.lower() or "veri yok" in raw_text.lower():
            continue

        cols = [c.strip() for c in raw_text.split("\t") if c.strip()]
        clean_title = clean_drug_title(cols[0] if cols else raw_text)
        row_ingredient = cols[1] if len(cols) >= 2 else (ingredient_filter or "Belirtilmemiş")

        s = score_drug_row(raw_text, clean_title, ingredient_filter)
        if s < 0:
            continue

        pdf_links = row.locator("a[href*='.pdf'], a[href*='kubKtAttachments']")
        link_count = await pdf_links.count()
        if link_count == 0:
            continue

        kt_href = None
        kub_href = None

        for j in range(link_count):
            link_el = pdf_links.nth(j)
            href = await link_el.get_attribute("href")
            link_text = (await link_el.inner_text()).strip().upper()
            if not href:
                continue

            upper_href = href.upper()
            if "KT" in link_text or "ONAYLIKT" in upper_href or "_KT" in upper_href:
                kt_href = href
            elif "KÜB" in link_text or "KUB" in link_text or "ONAYLIKB" in upper_href or "_KB" in upper_href or "_KUB" in upper_href:
                kub_href = href
            else:
                if link_count >= 2 and j == 0 and kub_href is None:
                    kub_href = href
                elif kt_href is None:
                    kt_href = href

        if kt_href or kub_href:
            candidates.append((s, clean_title, row_ingredient, kt_href, kub_href))

    return candidates


async def run_search_query(page: Page, query_text: str) -> bool:
    search_input = page.locator("input[type='search'], input[placeholder*='Ara']").first
    if await search_input.count() == 0:
        await page.goto(TITCK_KUB_KT_URL, wait_until="networkidle", timeout=45000)
        await try_expand_page_length(page)
        search_input = page.locator("input[type='search'], input[placeholder*='Ara']").first

    if await search_input.count() == 0:
        return False

    await search_input.click()
    await search_input.fill("")
    if query_text:
        await search_input.press_sequentially(query_text, delay=50)
    else:
        await search_input.dispatch_event("input")
        await search_input.dispatch_event("keyup")
    await page.keyboard.press("Enter")
    await asyncio.sleep(random.uniform(2.0, 3.2))
    return True


async def process_candidates(
    http_client: httpx.AsyncClient,
    candidates: list[tuple[int, str, str, str | None, str | None]],
    manifest: dict,
    downloaded_drugs: set[str],
    existing_urls: set[str],
    ingredient_categories: dict[str, str],
    default_category: str,
    max_to_take: int,
    max_total_drugs: int,
    delay_min: float,
    delay_max: float,
) -> int:
    candidates.sort(key=lambda x: x[0], reverse=True)
    added = 0

    for _, title, row_ingredient, kt_href, kub_href in candidates:
        if added >= max_to_take or len(downloaded_drugs) >= max_total_drugs:
            break

        drug_key = normalize_drug_key(title)
        if drug_key in downloaded_drugs:
            continue

        kategori = resolve_category(row_ingredient, ingredient_categories, fallback=default_category)
        success_any = False

        if kt_href:
            full_kt = kt_href if kt_href.startswith("http") else f"https://www.titck.gov.tr{kt_href}"
            if full_kt not in existing_urls:
                ok = await download_pdf(
                    http_client, full_kt, title, row_ingredient, kategori, "KT", manifest, delay_min, delay_max
                )
                if ok:
                    existing_urls.add(full_kt)
                    success_any = True

        if kub_href:
            full_kub = kub_href if kub_href.startswith("http") else f"https://www.titck.gov.tr{kub_href}"
            if full_kub not in existing_urls:
                ok = await download_pdf(
                    http_client, full_kub, title, row_ingredient, kategori, "KUB", manifest, delay_min, delay_max
                )
                if ok:
                    existing_urls.add(full_kub)
                    success_any = True

        if success_any:
            downloaded_drugs.add(drug_key)
            added += 1

    return added


async def discover_and_fetch(
    mode: str,
    max_drugs: int,
    max_per_ingredient: int,
    scan_limit_per_page: int,
    delay_min: float,
    delay_max: float,
) -> None:
    if not INGREDIENTS_PATH.exists():
        console.print("[red]Hata: pipelines/data/target_ingredients.json bulunamadı![/red]")
        return

    ingredients = load_json(INGREDIENTS_PATH, [])
    ingredient_categories = {
        item["etken_madde"].upper(): item["kategori"]
        for item in ingredients
        if isinstance(item, dict) and "etken_madde" in item and "kategori" in item
    }

    manifest = load_json(MANIFEST_PATH, {})
    downloaded_drugs: set[str] = set()
    existing_urls: set[str] = set()

    for k, v in manifest.items():
        if k == "files" or not isinstance(v, dict):
            continue
        rel_path = v.get("file_path")
        if rel_path and (BASE_DIR / rel_path).exists():
            if "ilac_adi" in v:
                downloaded_drugs.add(normalize_drug_key(v["ilac_adi"]))
            if "source_url" in v:
                existing_urls.add(v["source_url"])

    console.rule(
        f"[bold cyan]PharmaTrace TİTCK Keşfi | Mevcut İlaç: {len(downloaded_drugs)} | Hedef: {max_drugs} | Mod: {mode}[/bold cyan]"
    )

    if len(downloaded_drugs) >= max_drugs:
        console.print(f"[bold green]Hedef ilaç sayısına ({max_drugs}) zaten ulaşılmış![/bold green]")
        return

    os.environ["TEMP"] = str(PW_TMP_DIR)
    os.environ["TMP"] = str(PW_TMP_DIR)
    os.environ["TMPDIR"] = str(PW_TMP_DIR)

    async with async_playwright() as p:
        launch_args = ["--no-sandbox", "--disable-gpu"]
        browser = None
        last_err: Exception | None = None
        for channel in (None, "msedge", "chrome"):
            try:
                kwargs = {"headless": True, "args": launch_args}
                if channel:
                    kwargs["channel"] = channel
                browser = await p.chromium.launch(**kwargs)
                break
            except Exception as exc:
                last_err = exc
        if browser is None:
            raise RuntimeError(f"Playwright Chromium/Edge/Chrome başlatılamadı: {last_err}")
        context = await browser.new_context(user_agent=HEADERS["User-Agent"])
        page = await context.new_page()

        await page.goto(TITCK_KUB_KT_URL, wait_until="networkidle", timeout=45000)
        await try_expand_page_length(page)

        async with httpx.AsyncClient() as http_client:
            # AŞAMA 1: Genişletilmiş Etken Madde Listesi Taraması
            if mode in ("hybrid", "ingredients"):
                console.rule(f"[bold cyan]Aşama 1: {len(ingredients)} Etken Madde Taraması[/bold cyan]")
                for idx, item in enumerate(ingredients, start=1):
                    if len(downloaded_drugs) >= max_drugs:
                        break

                    ing = item["etken_madde"]
                    kat = item["kategori"]
                    console.print(
                        f"\n[bold cyan][{idx}/{len(ingredients)}] Etken Madde:[/bold cyan] {ing} ({kat}) "
                        f"[Toplam: {len(downloaded_drugs)}/{max_drugs}]"
                    )

                    try:
                        if not await run_search_query(page, ing):
                            continue

                        ing_candidates: list[tuple[int, str, str, str | None, str | None]] = []
                        for page_num in range(1, 6):
                            page_cands = await collect_candidates_on_current_page(
                                page, ingredient_filter=ing, scan_limit=scan_limit_per_page
                            )
                            ing_candidates.extend(page_cands)
                            if len(ing_candidates) >= max_per_ingredient * 2:
                                break
                            if not await click_next_page(page):
                                break

                        if not ing_candidates:
                            console.print(f"  [yellow]Sonuç bulunamadı: {ing}[/yellow]")
                            continue

                        await process_candidates(
                            http_client=http_client,
                            candidates=ing_candidates,
                            manifest=manifest,
                            downloaded_drugs=downloaded_drugs,
                            existing_urls=existing_urls,
                            ingredient_categories=ingredient_categories,
                            default_category=kat,
                            max_to_take=max_per_ingredient,
                            max_total_drugs=max_drugs,
                            delay_min=delay_min,
                            delay_max=delay_max,
                        )
                    except Exception as exc:
                        console.print(f"  [red]Tarama hatası ({ing}):[/red] {exc}")

            # AŞAMA 2: Tam Katalog (Sayfalama + Alfabetik Önek) Taraması
            if mode in ("hybrid", "catalog") and len(downloaded_drugs) < max_drugs:
                console.rule(
                    f"[bold cyan]Aşama 2: Tam Katalog Keşfi (Mevcut: {len(downloaded_drugs)} / Hedef: {max_drugs})[/bold cyan]"
                )

                # Önce filtresiz tablo sayfalamasını dene
                try:
                    if await run_search_query(page, ""):
                        page_idx = 1
                        while len(downloaded_drugs) < max_drugs and page_idx <= 250:
                            page_cands = await collect_candidates_on_current_page(
                                page, ingredient_filter=None, scan_limit=scan_limit_per_page
                            )
                            if not page_cands:
                                break

                            added = await process_candidates(
                                http_client=http_client,
                                candidates=page_cands,
                                manifest=manifest,
                                downloaded_drugs=downloaded_drugs,
                                existing_urls=existing_urls,
                                ingredient_categories=ingredient_categories,
                                default_category="Genel",
                                max_to_take=len(page_cands),
                                max_total_drugs=max_drugs,
                                delay_min=delay_min,
                                delay_max=delay_max,
                            )
                            console.print(
                                f"[cyan][Filtresiz Sayfa {page_idx}][/cyan] +{added} yeni ilaç "
                                f"(Toplam: {len(downloaded_drugs)}/{max_drugs})"
                            )
                            if not await click_next_page(page):
                                break
                            page_idx += 1
                except Exception as exc:
                    console.print(f"[yellow]Filtresiz tablo taraması atlandı:[/yellow] {exc}")

                # Hedefe hâlâ ulaşılmadıysa alfabetik / iki harfli sorgularla tara
                if len(downloaded_drugs) < max_drugs:
                    for q_idx, prefix in enumerate(CATALOG_SEARCH_QUERIES, start=1):
                        if len(downloaded_drugs) >= max_drugs:
                            break

                        console.print(
                            f"\n[bold magenta][Katalog {q_idx}/{len(CATALOG_SEARCH_QUERIES)}] Önek: '{prefix}'[/bold magenta] "
                            f"(Toplam: {len(downloaded_drugs)}/{max_drugs})"
                        )
                        try:
                            if not await run_search_query(page, prefix):
                                continue

                            for _page_num in range(1, 15):
                                if len(downloaded_drugs) >= max_drugs:
                                    break
                                page_cands = await collect_candidates_on_current_page(
                                    page, ingredient_filter=None, scan_limit=scan_limit_per_page
                                )
                                if not page_cands:
                                    break

                                await process_candidates(
                                    http_client=http_client,
                                    candidates=page_cands,
                                    manifest=manifest,
                                    downloaded_drugs=downloaded_drugs,
                                    existing_urls=existing_urls,
                                    ingredient_categories=ingredient_categories,
                                    default_category="Genel",
                                    max_to_take=len(page_cands),
                                    max_total_drugs=max_drugs,
                                    delay_min=delay_min,
                                    delay_max=delay_max,
                                )
                                if not await click_next_page(page):
                                    break
                        except Exception as exc:
                            console.print(f"  [red]Önek tarama hatası ({prefix}):[/red] {exc}")

        await browser.close()

    total_docs = sum(1 for k, v in manifest.items() if k != "files" and isinstance(v, dict))
    console.rule(
        f"[bold green]Tamamlandı! Benzersiz İlaç: {len(downloaded_drugs)} | Toplam Resmi Belge (KT + KÜB): {total_docs}[/bold green]"
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="TİTCK KÜB/KT prospektüs indirici")
    parser.add_argument("--mode", choices=["hybrid", "ingredients", "catalog"], default="hybrid")
    parser.add_argument("--max-drugs", type=int, default=DEFAULT_MAX_TOTAL_DRUGS)
    parser.add_argument("--max-per-ingredient", type=int, default=DEFAULT_MAX_BRANDS_PER_INGREDIENT)
    parser.add_argument("--scan-limit", type=int, default=DEFAULT_SCAN_LIMIT_PER_PAGE)
    parser.add_argument("--delay-min", type=float, default=1.5)
    parser.add_argument("--delay-max", type=float, default=2.8)
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    asyncio.run(
        discover_and_fetch(
            mode=args.mode,
            max_drugs=args.max_drugs,
            max_per_ingredient=args.max_per_ingredient,
            scan_limit_per_page=args.scan_limit,
            delay_min=args.delay_min,
            delay_max=args.delay_max,
        )
    )
