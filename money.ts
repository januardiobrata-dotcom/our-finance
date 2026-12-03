export const isRupiah = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

/** 1234567 -> "Rp1.234.567"; negatif -> "−Rp1.234". */
export function formatRupiah(n: number): string {
  const neg = n < 0;
  const s = String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '−' : '') + 'Rp' + s;
}
/** "450.000", "Rp 450.000", "450000" -> 450000. Teks tanpa angka -> 0. */
export function parseRupiah(s: string): number {
  const d = s.replace(/[^\d]/g, '');
  return d ? Number(d) : 0;
}
