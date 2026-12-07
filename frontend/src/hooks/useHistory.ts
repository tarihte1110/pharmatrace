import { useCallback, useEffect, useState } from 'react';
import type { ChatMessage } from '@/types/drug';

export interface Session {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

const KEY = 'pharmatrace.sessions.v1';
const MAX_SESSIONS = 30;

function load(): Session[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useHistory() {
  const [sessions, setSessions] = useState<Session[]>(load);
  const [activeId, setActiveId] = useState<string>(() => crypto.randomUUID());

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(sessions));
    } catch {
      // shortcut: quota aşılırsa geçmiş yalnızca bellekte kalır, kalıcı depo gerekirse backend'e taşı
    }
  }, [sessions]);

  const active: Session = sessions.find((s) => s.id === activeId) ?? {
    id: activeId,
    title: '',
    updatedAt: 0,
    messages: [],
  };

  const update = useCallback((id: string, messages: ChatMessage[]) => {
    if (messages.length === 0) return;
    setSessions((prev) => {
      const old = prev.find((s) => s.id === id);
      const title = old?.title ?? messages[0].content.slice(0, 64);
      const rest = prev.filter((s) => s.id !== id);
      return [{ id, title, updatedAt: Date.now(), messages }, ...rest].slice(0, MAX_SESSIONS);
    });
  }, []);

  const remove = useCallback(
    (id: string) => {
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setActiveId((current) => (current === id ? crypto.randomUUID() : current));
    },
    [],
  );

  return {
    sessions,
    active,
    select: setActiveId,
    create: () => setActiveId(crypto.randomUUID()),
    update,
    remove,
  };
}
