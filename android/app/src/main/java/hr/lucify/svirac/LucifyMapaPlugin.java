package hr.lucify.svirac;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.media.MediaMetadataRetriever;
import android.media.MediaScannerConnection;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Mapa s pjesmama: što se s računala povuče u nju, to svira.
 *
 * Mapa je `Android/media/hr.lucify.svirac`. Nju Android daje aplikaciji bez
 * ijednoga dopuštenja, a vidi se i s računala, kroz USB. Pjesme se odande **ne
 * prepisuju** nikamo: sviraju s mjesta na kojem leže, pa nema ni uvoza ni
 * dvostruko zauzetoga mjesta.
 *
 * Sve o pjesmi stoji u njoj samoj: Lucify za računalo upiše u oznaku `LUCIFY`
 * redak iz svojega popisa, uz naslov i omot. Tuđa snimka, bez te oznake, isto
 * prolazi, s onim što o njoj kaže Android.
 *
 * Pročitano se pamti u kazalu (`mapa.json`), pa se pri otvaranju ne čita
 * nijedna snimka, nego samo kazalo, a mapa se pregleda poslije, u pozadini.
 */
@CapacitorPlugin(name = "LucifyMapa")
public class LucifyMapaPlugin extends Plugin {

    private static final String TAG = "LucifyMapa";
    private static final String UPUTA = "POVUCI PJESME OVAMO.txt";
    /** Prazna datoteka uz ime uklonjene pjesme: računalo je po njoj ne nudi opet. */
    private static final String UKLONJENO = ".uklonjeno";
    private static final Set<String> NASTAVCI = new HashSet<>(Arrays.asList("mp3", "m4a", "aac", "ogg", "opus", "flac", "wav"));
    /** Koliko novih snimaka ide u jedan pregled, da se pjesme pojavljuju redom, a ne tek na kraju. */
    private static final int U_JEDNOM_PREGLEDU = 60;
    /** Oznaka veća od ovoga nije oznaka nego pokvarena datoteka. */
    private static final int NAJVECA_OZNAKA = 24 * 1024 * 1024;
    private static final int OMOT_MALI = 144;
    private static final int OMOT_VELIKI = 640;

    /** Jedna nit za kazalo i pregled, da se dva pregleda ne preklope. */
    private final ExecutorService nit = Executors.newSingleThreadExecutor();

    /** Put datoteke → redak kazala. Dira ga samo `nit`. */
    private Map<String, JSONObject> kazalo;
    private long vrijemeMapa = -1;
    private boolean prosliPutNovo = true;

    private List<File> mape() {
        List<File> van = new ArrayList<>();
        for (File f : getContext().getExternalMediaDirs()) if (f != null) van.add(f);
        return van;
    }

    private File mapaOmota() {
        File f = new File(getContext().getFilesDir(), "omoti");
        f.mkdirs();
        return f;
    }

    private File kazaloDatoteka() {
        return new File(getContext().getFilesDir(), "mapa.json");
    }

    @Override
    public void load() {
        nit.submit(() -> {
            /* Mapa se na računalu vidi tek kad je Android upiše u svoj popis, a
               upiše je kad u njoj ima datoteke. Uputa je zato i natpis i razlog. */
            for (File mapa : mape()) {
                try {
                    mapa.mkdirs();
                    File uputa = new File(mapa, UPUTA);
                    if (!uputa.exists()) {
                        pisi(
                            uputa,
                            "Ovamo povuci pjesme s racunala. Lucify ih pokupi sam.\r\nDrag songs from the computer into this folder. Lucify picks them up by itself.\r\n"
                        );
                        MediaScannerConnection.scanFile(getContext(), new String[] { uputa.getAbsolutePath() }, null, null);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "mapa se ne da pripremiti", e);
                }
            }
        });
    }

    /* ---------- ono što zove stranica ---------- */

    /** Ono što kazalo već zna, odmah, bez ijednoga pogleda u mapu. */
    @PluginMethod
    public void stanje(PluginCall call) {
        nit.submit(() -> {
            try {
                ucitajKazalo();
                call.resolve(odgovor(false, false));
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    /** Pregled mape. `promjena` kaže ima li što novo, a `jos` da posao nije gotov. */
    @PluginMethod
    public void pregledaj(PluginCall call) {
        nit.submit(() -> {
            try {
                ucitajKazalo();
                boolean[] ishod = pregled();
                if (!ishod[0]) {
                    JSObject o = new JSObject();
                    o.put("promjena", false);
                    o.put("jos", ishod[1]);
                    call.resolve(o);
                    return;
                }
                call.resolve(odgovor(true, ishod[1]));
            } catch (Exception e) {
                Log.w(TAG, "pregled nije uspio", e);
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    /** Pjesma van iz mape, sa svojim omotom. */
    @PluginMethod
    public void ukloni(PluginCall call) {
        final String put = call.getString("put", "");
        nit.submit(() -> {
            try {
                ucitajKazalo();
                JSONObject redak = kazalo.get(put);
                /* Briše se samo ono što je u kazalu, dakle ono iz vlastite mape. */
                if (redak == null) {
                    call.reject("Te pjesme nema u mapi.");
                    return;
                }
                File f = new File(put);
                if (f.exists() && !f.delete()) {
                    call.reject("Pjesma se nije dala obrisati.");
                    return;
                }
                File trag = new File(put + UKLONJENO);
                pisi(trag, "");
                MediaScannerConnection.scanFile(getContext(), new String[] { put, trag.getAbsolutePath() }, null, null);
                obrisiOmot(redak);
                kazalo.remove(put);
                spremiKazalo();
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    private JSObject odgovor(boolean promjena, boolean jos) throws JSONException {
        JSObject o = new JSObject();
        JSONArray pjesme = new JSONArray();
        for (JSONObject redak : kazalo.values()) if (!redak.optBoolean("neispravna")) pjesme.put(redak);
        o.put("pjesme", pjesme);
        o.put("omoti", mapaOmota().getAbsolutePath());
        List<File> m = mape();
        o.put("mapa", m.isEmpty() ? "" : m.get(0).getAbsolutePath());
        o.put("promjena", promjena);
        o.put("jos", jos);
        JSONObject popisi = popisi();
        if (popisi != null) o.put("popisi", popisi);
        return o;
    }

    /* ---------- kazalo ---------- */

    private void ucitajKazalo() {
        if (kazalo != null) return;
        kazalo = new HashMap<>();
        try {
            JSONArray niz = new JSONArray(new String(citaj(kazaloDatoteka()), StandardCharsets.UTF_8));
            for (int i = 0; i < niz.length(); i++) {
                JSONObject o = niz.getJSONObject(i);
                kazalo.put(o.getString("put"), o);
            }
        } catch (Exception e) {
            /* Bez kazala se mapa samo pročita iznova. */
        }
    }

    private void spremiKazalo() throws IOException {
        File nova = new File(getContext().getFilesDir(), "mapa.json.nova");
        pisi(nova, new JSONArray(kazalo.values()).toString());
        if (!nova.renameTo(kazaloDatoteka())) throw new IOException("Kazalo se ne da spremiti.");
    }

    /* ---------- pregled ---------- */

    /** @return { promijenilo se, ima još } */
    private boolean[] pregled() throws Exception {
        List<File> sve = new ArrayList<>();
        long vrijeme = 0;
        for (File mapa : mape()) vrijeme = vrijeme * 31 + skupi(mapa, sve, 0);
        /* Mapa kojoj se vrijeme nije promijenilo nije dobila ni izgubila ništa.
           Iznimka je pregled odmah iza onoga koji je našao novo: snimka se tada
           možda još kopirala, pa joj se provjeri veličina. */
        if (vrijeme == vrijemeMapa && !prosliPutNovo) return new boolean[] { false, false };

        boolean promjena = false;
        Set<String> tu = new HashSet<>();
        List<File> nove = new ArrayList<>();
        for (File f : sve) {
            tu.add(f.getAbsolutePath());
            JSONObject redak = kazalo.get(f.getAbsolutePath());
            if (redak == null || redak.optLong("velicina") != f.length() || redak.optLong("mijenjano") != f.lastModified()) nove.add(f);
        }
        for (Iterator<Map.Entry<String, JSONObject>> i = kazalo.entrySet().iterator(); i.hasNext();) {
            Map.Entry<String, JSONObject> u = i.next();
            if (tu.contains(u.getKey())) continue;
            obrisiOmot(u.getValue());
            i.remove();
            promjena = true;
        }

        boolean jos = nove.size() > U_JEDNOM_PREGLEDU;
        List<File> sada = jos ? nove.subList(0, U_JEDNOM_PREGLEDU) : nove;
        if (!sada.isEmpty()) {
            ExecutorService radnici = Executors.newFixedThreadPool(3);
            try {
                List<Future<JSONObject>> poslovi = new ArrayList<>();
                for (File f : sada) poslovi.add(radnici.submit(() -> procitaj(f)));
                for (Future<JSONObject> p : poslovi) {
                    JSONObject redak = p.get();
                    kazalo.put(redak.getString("put"), redak);
                }
            } finally {
                radnici.shutdown();
            }
            promjena = true;
        }
        if (!jos) makniStare();
        if (promjena) spremiKazalo();

        prosliPutNovo = !nove.isEmpty();
        vrijemeMapa = vrijeme;
        return new boolean[] { promjena, jos };
    }

    /** Sve snimke u mapi i podmapama. Vraća zbirno vrijeme promjene mapa. */
    private long skupi(File mapa, List<File> van, int dubina) {
        long vrijeme = mapa.lastModified();
        File[] djeca = mapa.listFiles();
        if (djeca == null) return vrijeme;
        for (File f : djeca) {
            String ime = f.getName();
            if (ime.startsWith(".")) continue;
            int tocka = ime.lastIndexOf('.');
            if (tocka > 0 && NASTAVCI.contains(ime.substring(tocka + 1).toLowerCase(Locale.ROOT))) {
                if (f.length() > 0) van.add(f);
            } else if (dubina < 4 && f.isDirectory()) {
                vrijeme = vrijeme * 31 + skupi(f, van, dubina + 1);
            }
        }
        return vrijeme;
    }

    /**
     * Ista pjesma stigla drugi put, pod ispravljenim imenom: starija snimka
     * odlazi. Briše se samo ako obje nose oznaku Lucifyja i ona druga je doista
     * izvezena poslije.
     */
    private void makniStare() {
        Map<String, JSONObject> poId = new HashMap<>();
        List<JSONObject> stare = new ArrayList<>();
        for (JSONObject o : kazalo.values()) {
            if (o.optLong("izvezeno") <= 0) continue;
            JSONObject prije = poId.get(o.optString("id"));
            if (prije == null) {
                poId.put(o.optString("id"), o);
            } else if (prije.optLong("izvezeno") < o.optLong("izvezeno")) {
                stare.add(prije);
                poId.put(o.optString("id"), o);
            } else if (prije.optLong("izvezeno") > o.optLong("izvezeno")) {
                stare.add(o);
            }
        }
        for (JSONObject o : stare) {
            File f = new File(o.optString("put"));
            if (f.delete()) {
                MediaScannerConnection.scanFile(getContext(), new String[] { f.getAbsolutePath() }, null, null);
                obrisiOmot(o);
                kazalo.remove(o.optString("put"));
            }
        }
    }

    /** Najnoviji `Popisi ….json` u mapi: vlastiti popisi s računala. */
    private JSONObject popisi() {
        JSONObject najnoviji = null;
        for (File mapa : mape()) {
            File[] djeca = mapa.listFiles((d, ime) -> ime.startsWith("Popisi") && ime.endsWith(".json"));
            if (djeca == null) continue;
            for (File f : djeca) {
                try {
                    JSONObject o = new JSONObject(new String(citaj(f), StandardCharsets.UTF_8));
                    if (najnoviji == null || o.optLong("vrijeme") > najnoviji.optLong("vrijeme")) najnoviji = o;
                } catch (Exception e) {
                    /* Još se kopira, ili nije naš: pogledat će se idući put. */
                }
            }
        }
        return najnoviji;
    }

    /* ---------- jedna snimka ---------- */

    private JSONObject procitaj(File f) throws JSONException {
        JSONObject o = new JSONObject();
        o.put("put", f.getAbsolutePath());
        o.put("velicina", f.length());
        o.put("mijenjano", f.lastModified());
        String kljuc = sazetak(f.getAbsolutePath());
        byte[] slika = null;
        try {
            Oznaka oznaka = procitajOznaku(f);
            slika = oznaka.slika;
            if (oznaka.lucify != null) {
                JSONObject iz = new JSONObject(oznaka.lucify);
                for (Iterator<String> i = iz.keys(); i.hasNext();) {
                    String k = i.next();
                    if (!o.has(k)) o.put(k, iz.get(k));
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "oznaka se ne da pročitati: " + f.getName());
        }

        if (o.optString("id").isEmpty() || o.optString("naslov").isEmpty()) {
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(f.getAbsolutePath());
                String ime = f.getName().substring(0, f.getName().lastIndexOf('.'));
                int crta = ime.indexOf(" - ");
                String naslov = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
                String izvodac = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
                String trajanje = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                o.put("id", "mapa-" + kljuc);
                o.put("naslov", prazno(naslov) ? (crta > 0 ? ime.substring(crta + 3) : ime) : naslov);
                o.put("izvodac", prazno(izvodac) ? (crta > 0 ? ime.substring(0, crta) : "") : izvodac);
                o.put("trajanje", trajanje == null ? 0 : Math.round(Long.parseLong(trajanje) / 1000.0));
                o.put("dodano", new java.text.SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(new java.util.Date()));
                if (slika == null) slika = r.getEmbeddedPicture();
            } catch (Exception e) {
                /* Ne da se svirati, ili se još kopira. Ostaje u kazalu skrivena,
                   da se ne čita pri svakom pregledu; čim se datoteka promijeni,
                   pročita se opet. */
                o.put("neispravna", true);
            } finally {
                try {
                    r.release();
                } catch (Exception e) {
                    /* nema se što */
                }
            }
        }
        if (slika != null && spremiOmote(kljuc, slika)) o.put("slika", kljuc);
        return o;
    }

    private static boolean prazno(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static class Oznaka {
        String lucify;
        byte[] slika;
    }

    /** Iz ID3v2 oznake samo dvoje: redak Lucifyja (`TXXX:LUCIFY`) i omot (`APIC`). */
    private static Oznaka procitajOznaku(File f) throws IOException {
        Oznaka van = new Oznaka();
        try (DataInputStream u = new DataInputStream(new FileInputStream(f))) {
            byte[] z = new byte[10];
            u.readFully(z);
            if (z[0] != 'I' || z[1] != 'D' || z[2] != '3') return van;
            int inacica = z[3];
            int velicina = sedam(z, 6);
            if ((inacica != 3 && inacica != 4) || velicina <= 0 || velicina > NAJVECA_OZNAKA || velicina > f.length()) return van;
            /* Nesinkroniziranu oznaku i prošireno zaglavlje ffmpeg ne piše; takvu čita Android. */
            if ((z[5] & 0xC0) != 0) return van;
            byte[] b = new byte[velicina];
            u.readFully(b);
            int p = 0;
            while (p + 10 <= b.length && b[p] != 0) {
                String ime = new String(b, p, 4, StandardCharsets.ISO_8859_1);
                int n = inacica == 4 ? sedam(b, p + 4) : osam(b, p + 4);
                p += 10;
                if (n <= 0 || n > b.length - p) break;
                if (ime.equals("TXXX") && van.lucify == null) {
                    int kraj = krajNiske(b, p + 1, p + n, b[p]);
                    if (niska(b, p + 1, kraj, b[p]).equalsIgnoreCase("LUCIFY")) {
                        int od = Math.min(kraj + sirina(b[p]), p + n);
                        String v = niska(b, od, p + n, b[p]);
                        int nula = v.indexOf('\0');
                        van.lucify = nula >= 0 ? v.substring(0, nula) : v;
                    }
                } else if (ime.equals("APIC") && van.slika == null) {
                    int q = krajNiske(b, p + 1, p + n, (byte) 0) + 2;
                    if (q < p + n) {
                        q = krajNiske(b, q, p + n, b[p]) + sirina(b[p]);
                        if (q < p + n) van.slika = Arrays.copyOfRange(b, q, p + n);
                    }
                }
                p += n;
            }
        }
        return van;
    }

    private static int sedam(byte[] b, int i) {
        return ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);
    }

    private static int osam(byte[] b, int i) {
        return ((b[i] & 0xff) << 24) | ((b[i + 1] & 0xff) << 16) | ((b[i + 2] & 0xff) << 8) | (b[i + 3] & 0xff);
    }

    private static int sirina(byte kod) {
        return kod == 1 || kod == 2 ? 2 : 1;
    }

    private static int krajNiske(byte[] b, int od, int kraj, byte kod) {
        int s = sirina(kod);
        for (int i = od; i + s <= kraj; i += s) if (b[i] == 0 && (s == 1 || b[i + 1] == 0)) return i;
        return kraj;
    }

    private static String niska(byte[] b, int od, int kraj, byte kod) {
        if (kraj <= od) return "";
        Charset c = kod == 1
            ? StandardCharsets.UTF_16
            : kod == 2 ? StandardCharsets.UTF_16BE : kod == 3 ? StandardCharsets.UTF_8 : StandardCharsets.ISO_8859_1;
        return new String(b, od, kraj - od, c);
    }

    /* ---------- omoti ---------- */

    /**
     * Omot u dvije mjere: mala za popis i velika za otvoreni svirač. Izvorni je
     * 1280 × 720, pa bi svaki redak popisa inače raspakirao tri i pol megabajta
     * za sličicu od četrdeset točaka, i od toga je mobitel zapinjao.
     */
    private boolean spremiOmote(String kljuc, byte[] slika) {
        try {
            BitmapFactory.Options mjere = new BitmapFactory.Options();
            mjere.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(slika, 0, slika.length, mjere);
            int manja = Math.min(mjere.outWidth, mjere.outHeight);
            if (manja <= 0) return false;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = 1;
            while (manja / (o.inSampleSize * 2) >= OMOT_VELIKI) o.inSampleSize *= 2;
            Bitmap cijela = BitmapFactory.decodeByteArray(slika, 0, slika.length, o);
            if (cijela == null) return false;
            zapisiOmot(cijela, OMOT_VELIKI, new File(mapaOmota(), kljuc + "-v.jpg"));
            zapisiOmot(cijela, OMOT_MALI, new File(mapaOmota(), kljuc + "-m.jpg"));
            cijela.recycle();
            return true;
        } catch (Exception | OutOfMemoryError e) {
            return false;
        }
    }

    /** Izrez iz sredine, kao `object-fit: cover` u popisu, stisnut na mjeru. */
    private static void zapisiOmot(Bitmap izvor, int mjera, File kamo) throws IOException {
        int s = Math.min(izvor.getWidth(), izvor.getHeight());
        int c = Math.min(mjera, s);
        int x = (izvor.getWidth() - s) / 2;
        int y = (izvor.getHeight() - s) / 2;
        Bitmap mala = Bitmap.createBitmap(c, c, Bitmap.Config.ARGB_8888);
        android.graphics.Paint kist = new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);
        /* Veliko smanjenje odjednom preskače točke, pa se smanjuje na pola dok ide. */
        Bitmap radna = izvor;
        Rect odakle = new Rect(x, y, x + s, y + s);
        while (odakle.width() >= c * 2) {
            int pola = odakle.width() / 2;
            Bitmap manja = Bitmap.createBitmap(pola, pola, Bitmap.Config.ARGB_8888);
            new android.graphics.Canvas(manja).drawBitmap(radna, odakle, new Rect(0, 0, pola, pola), kist);
            if (radna != izvor) radna.recycle();
            radna = manja;
            odakle = new Rect(0, 0, pola, pola);
        }
        new android.graphics.Canvas(mala).drawBitmap(radna, odakle, new Rect(0, 0, c, c), kist);
        if (radna != izvor) radna.recycle();
        try (OutputStream van = new FileOutputStream(kamo)) {
            mala.compress(Bitmap.CompressFormat.JPEG, 84, van);
        }
        mala.recycle();
    }

    private void obrisiOmot(JSONObject redak) {
        String kljuc = redak.optString("slika");
        if (kljuc.isEmpty()) return;
        new File(mapaOmota(), kljuc + "-m.jpg").delete();
        new File(mapaOmota(), kljuc + "-v.jpg").delete();
    }

    /* ---------- sitno ---------- */

    private static String sazetak(String s) {
        try {
            byte[] h = MessageDigest.getInstance("MD5").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder van = new StringBuilder();
            for (byte b : h) van.append(String.format("%02x", b));
            return van.toString();
        } catch (Exception e) {
            return Integer.toHexString(s.hashCode());
        }
    }

    private static byte[] citaj(File f) throws IOException {
        try (InputStream u = new FileInputStream(f); ByteArrayOutputStream van = new ByteArrayOutputStream()) {
            byte[] komad = new byte[16384];
            int n;
            while ((n = u.read(komad)) != -1) van.write(komad, 0, n);
            return van.toByteArray();
        }
    }

    private static void pisi(File f, String s) throws IOException {
        try (OutputStream van = new FileOutputStream(f)) {
            van.write(s.getBytes(StandardCharsets.UTF_8));
        }
    }
}
