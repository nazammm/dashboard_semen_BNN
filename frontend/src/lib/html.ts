/** Escape teks sebelum masuk ke HTML Leaflet (tooltip / popup / divIcon menafsirkan string sebagai HTML). */
export const escHtml = (x: unknown) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
