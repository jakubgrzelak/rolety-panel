// Zmniejszanie zdjęć przed zapisem w Storage (koszt miejsca): dłuższy bok najwyżej 2000 px, JPEG, cel ok. 0,5 MB.
// JPEG, bo czyta go i Claude, i pdf-lib (zdjęcia w PDF). Gdy coś pójdzie nie tak, zapisujemy oryginał.
import sharp from 'sharp';

export const CEL_BAJTOW = 500 * 1024;
const PROBY = [{ bok: 2000, q: 80 }, { bok: 1800, q: 72 }, { bok: 1600, q: 65 }, { bok: 1400, q: 60 }];

export async function zmniejsz(buf: Buffer, mime: string): Promise<{ buf: Buffer; mime: string }> {
  try {
    const meta = await sharp(buf).metadata();
    const dluzszy = Math.max(meta.width ?? 0, meta.height ?? 0);
    // już małe i poprawnie obrócone JPEG: bez ponownej kompresji (każda kompresja traci jakość)
    if (mime === 'image/jpeg' && buf.length <= CEL_BAJTOW && dluzszy <= 2000 && (meta.orientation ?? 1) === 1) return { buf, mime };
    let wynik: Buffer | null = null;
    for (const p of PROBY) {
      wynik = await sharp(buf).rotate().resize({ width: p.bok, height: p.bok, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: p.q, mozjpeg: true }).toBuffer();
      if (wynik.length <= CEL_BAJTOW) break;
    }
    return wynik && wynik.length < buf.length ? { buf: wynik, mime: 'image/jpeg' } : { buf, mime };
  } catch (e) {
    console.error('Zmniejszanie zdjęcia:', e);
    return { buf, mime };
  }
}
