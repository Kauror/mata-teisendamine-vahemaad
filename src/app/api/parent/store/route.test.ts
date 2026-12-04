import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { POST } from '@/app/api/parent/store/route';
import { PUT } from '@/app/api/parent/store/[id]/route';
import { createStoreItem } from '@/lib/store';

// Audit 4.12 (P3): a price of 0 or an empty price was silently saved as 15
// (`Number(body.price || 15)`). It must be refused with a message instead.

vi.mock('@/lib/parentAuth', () => ({ hasParentSession: async () => true }));

const item = (price: unknown) => ({ title: 'Jäätis', description: '', price, visibility: 'both', stockType: 'unlimited' });
const request = (method: string, body: unknown) => new NextRequest('https://example.test/api/parent/store', {
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});
const prices = () => (db.prepare('SELECT price FROM store_items WHERE deletedAt IS NULL ORDER BY id').all() as Array<{ price: number }>).map((row) => row.price);

beforeEach(() => {
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM store_purchases; DELETE FROM store_item_hidden_dates; DELETE FROM store_items;');
  db.pragma('foreign_keys = ON');
});

describe('parent store item price', () => {
  it('refuses a new item priced 0, empty or missing instead of saving 15', async () => {
    for (const price of [0, '', null, undefined]) {
      const response = await POST(request('POST', item(price)));
      expect(response.status).toBe(400);
      expect(((await response.json()) as { message: string }).message).toContain('Hind');
    }
    expect(prices()).toEqual([]);
  });

  it('saves the price the parent typed', async () => {
    expect((await POST(request('POST', item(7)))).status).toBe(201);
    expect(prices()).toEqual([7]);
  });

  it('refuses changing an item to price 0 and keeps the old price', async () => {
    const id = Number(createStoreItem({ title: 'Jäätis', price: 5, visibility: 'both', stockType: 'unlimited' }));
    const response = await PUT(request('PUT', item(0)), { params: Promise.resolve({ id: String(id) }) });
    expect(response.status).toBe(400);
    expect(prices()).toEqual([5]);
  });
});
