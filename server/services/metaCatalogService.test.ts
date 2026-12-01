import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/prisma', () => ({
  prisma: { whatsAppConnection: { findUnique: vi.fn() } },
}));
vi.mock('./metaApiClient', () => ({
  getIntegrationSetting: vi.fn().mockResolvedValue({}),
  getMetaCatalogAccessToken: vi.fn().mockResolvedValue('catalog-token'),
  getMetaAccessTokenForPhone: vi.fn().mockResolvedValue('phone-token'),
  getMetaAccessToken: vi.fn().mockResolvedValue('token'),
}));

import { prisma } from '../lib/prisma';
import {
  CatalogAccessError, fetchMetaCatalogProducts, findWhatsAppCartCatalogProducts,
} from './metaCatalogService';

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.whatsAppConnection.findUnique).mockResolvedValue({
    wabaId: '200', metaCatalogId: '222',
  } as never);
});

describe('WhatsApp cart catalog products', () => {
  it('resolves the cart retailer ID on later pages and shares concurrent catalog reads', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const { pathname, searchParams } = new URL(url);
      if (!pathname.endsWith('/products')) return json({ id: '777', name: 'Cart catalog' });
      if (!searchParams.has('after')) {
        return json({
          data: [{ id: '100', retailer_id: 'other', name: 'Other' }],
          paging: { next: 'https://graph.facebook.com/next', cursors: { after: 'page-2' } },
        });
      }
      return json({ data: [{
        id: '101', retailer_id: '3vg94tl0zb', name: 'Tablet Rawatan Parut Actiscar',
        image_url: 'https://example.com/actiscar.jpg',
      }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const [products, otherProducts] = await Promise.all([
      findWhatsAppCartCatalogProducts('777', ['3vg94tl0zb', 'missing']),
      findWhatsAppCartCatalogProducts('777', ['other']),
    ]);

    expect(products).toEqual([{
      retailerId: '3vg94tl0zb', name: 'Tablet Rawatan Parut Actiscar',
      imageUrl: 'https://example.com/actiscar.jpg',
    }]);
    expect(otherProducts.map((product) => product.retailerId)).toEqual(['other']);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('can retry a failed lookup without affecting other catalogs with the same retailer ID', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const { pathname } = new URL(url);
      const catalogId = pathname.split('/')[2];
      if (!pathname.endsWith('/products')) return json({ id: catalogId });
      return json({ data: [{ retailer_id: 'shared', name: `Product in ${catalogId}` }] });
    });
    fetchMock.mockRejectedValueOnce(new Error('Meta unavailable'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(findWhatsAppCartCatalogProducts('888', ['shared'])).rejects.toThrow('Meta unavailable');
    await expect(findWhatsAppCartCatalogProducts('888', ['shared'])).resolves.toMatchObject([{ name: 'Product in 888' }]);
    await expect(findWhatsAppCartCatalogProducts('999', ['shared'])).resolves.toMatchObject([{ name: 'Product in 999' }]);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('phone-scoped catalog products', () => {
  it('rejects the previous phone catalog before reading its products', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({ id: '222', name: 'Current catalog' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchMetaCatalogProducts('111', {}, '2000')).rejects.toMatchObject({
      name: 'CatalogAccessError', statusCode: 403, code: 'CATALOG_PHONE_MISMATCH',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/222?');
  });

  it('loads products from the catalog bound to the current phone', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => (
      json(url.includes('/products?')
        ? { data: [{ id: '333', retailer_id: 'sku', name: 'Product' }] }
        : { id: '222', name: 'Current catalog' })
    ));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMetaCatalogProducts('222', {}, '2000');
    expect(result.catalog.id).toBe('222');
    expect(result.products).toEqual([expect.objectContaining({ id: '333', retailerId: 'sku' })]);
    expect(prisma.whatsAppConnection.findUnique).toHaveBeenCalledWith({
      where: { phoneNumberId: '2000' }, select: { wabaId: true, metaCatalogId: true },
    });
  });

  it('keeps upstream failures distinct from catalog mismatches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { message: 'Token expired' } }), { status: 401 },
    )));

    const error = await fetchMetaCatalogProducts('222', {}, '2000').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CatalogAccessError);
  });
});
