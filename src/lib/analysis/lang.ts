/**
 * Lightweight, dependency-free language identification for short web copy.
 * Uses per-language lexicons (function words + very common website vocabulary) and a few
 * character hints. It is tuned for en / fr / es and has basic support for de / it / pt / nl.
 * Accuracy on very short strings is intentionally low-confidence so they route to "Needs Review".
 */
const LEX: Record<string, string> = {
  en: `the of and to in is that for it as with was on be by this are or at from your we our you have an can all will more not their they but has which one about us contact home products product services service solutions solution learn explore read view see get find search news careers career company team industry industries support download request quote sign login log menu close open submit send email phone address name message first last new best help how what who where when why please thank terms privacy policy cookies accept cookie back next previous page share follow subscribe newsletter resources customers customer partners global worldwide quality safety technology innovation who whose its been were had do does did them these those there then than also only other any each such into over just out up so if no yes up down here now today work works working use used using make made provide provides providing offer offers range wide leading expertise experience years business businesses world every across through together better meet join discover visit location locations view details apply filter results show hideland free shop buy cart order orders checkout select choose language country region site website online corporate team business history values careers leadership sustainability foundation family metals steel packaging manufacturing distribution customer customers launches named top employer portal annual report reports story stories events event insights blog article articles overview benefits strategy community commitment employees people culture safety environment locations global offices mission vision`,
  fr: `le la les un une des du de et en à au aux est sont pour que qui dans par sur avec ce cette ces son sa ses leur leurs nous vous ils elles notre nos votre vos pas plus ou où mais comme être avoir fait faire tout tous toute toutes très aussi sans sous entre chez même cela ça il elle je tu on se si ne y d l qu c j accueil produits produit services service solutions solution découvrir découvrez lire voir savoir contactez contact entreprise équipe carrière carrières actualités recherche rechercher télécharger demander devis connexion menu fermer ouvrir envoyer courriel téléphone adresse nom message prénom merci conditions confidentialité politique témoins accepter retour suivant précédent page partager suivre abonner infolettre ressources clients partenaires mondial qualité sécurité technologie innovation propos sommes nos depuis ans années expérience gamme large offre offrons propose proposons fournir fournissons leader monde chaque ensemble mieux rencontrer joindre visiter emplacement emplacements détails postuler filtrer résultats afficher masquer boutique acheter panier commande commandes choisir sélectionner langue pays région site web ligne gratuit ici maintenant aujourd'hui travail travaille entreprise équipe histoire valeurs carrières direction durabilité fondation familiale métaux acier emballage fabrication distribution lance nommé meilleur employeur portail rapport annuel événements événement perspectives article articles aperçu avantages stratégie communauté engagement employés personnes culture environnement bureaux mission vision consulter rse`,
  es: `el la los las un una unos unas de del y en a al es son para que quien por con sin sobre este esta estos estas su sus nuestro nuestra nuestros nuestras vuestro no más o pero como ser estar haber hacer todo todos toda todas muy también entre desde hasta cuando donde porque yo tú él ella nosotros usted ustedes se si lo le les me mi tu inicio productos producto servicios servicio soluciones solución descubrir descubra leer ver saber conozca contacto contáctenos empresa equipo carrera carreras noticias búsqueda buscar descargar solicitar cotización iniciar sesión menú cerrar abrir enviar correo teléfono dirección nombre mensaje apellido gracias términos privacidad política cookies aceptar volver siguiente anterior página compartir seguir suscribirse boletín recursos clientes socios global mundial calidad seguridad tecnología innovación acerca quiénes somos años experiencia gama amplia oferta ofrecemos proporcionamos líder mundo cada juntos mejor conocer unirse visitar ubicación ubicaciones detalles aplicar filtrar resultados mostrar ocultar tienda comprar carrito pedido pedidos elegir seleccionar idioma país región sitio web línea gratis aquí ahora hoy trabajo trabaja empresa equipo historia valores carreras liderazgo sostenibilidad fundación familiar metales acero embalaje fabricación distribución lanza nombrado mejor empleador portal informe anual eventos evento perspectivas artículo artículos resumen beneficios estrategia comunidad compromiso empleados personas cultura medio ambiente oficinas misión visión consultar`,
  de: `der die das und ist nicht mit für von zu den im auf ein eine einen wir sie unser unsere ihr ihre mehr kontakt startseite produkte lösungen unternehmen dienstleistungen über uns auch oder wie wird sind bei aus nach als es sich dem des`,
  it: `il lo la le gli un una di e che per con non sono del della dei delle nel nella più nostro nostra nostri contatti prodotti soluzioni azienda servizi chi siamo anche come ma al alla`,
  pt: `o a os as um uma de do da dos das e que para com não mais nosso nossa nossos contato produtos soluções empresa serviços em no na nas nos sobre também como mas ao`,
  nl: `de het een en van is niet met voor op te in dat die zijn wij ons onze meer contact producten oplossingen bedrijf diensten over ook als maar`,
};

import { francAll } from "franc-min";

const ISO3: Record<string, string> = { en: "eng", fr: "fra", es: "spa", de: "deu", it: "ita", pt: "por", nl: "nld" };
const ISO2 = Object.fromEntries(Object.entries(ISO3).map(([k, v]) => [v, k]));

const lexicon: Record<string, Set<string>> = {};
const owners = new Map<string, number>();
for (const [lang, words] of Object.entries(LEX)) {
  lexicon[lang] = new Set(words.split(/\s+/).filter(Boolean));
  for (const w of lexicon[lang]) owners.set(w, (owners.get(w) || 0) + 1);
}

export const SUPPORTED_DETECT = Object.keys(LEX);

const CHAR_HINTS: Record<string, RegExp> = {
  fr: /[àâçèêëîïôùûœ]/g,
  es: /[ñ¿¡]/g,
  de: /[äöüß]/g,
  pt: /[ãõ]/g,
};

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}]+/gu) || []).filter(Boolean);
}

export interface Detection {
  lang: string; // "und" when undetermined
  confidence: number; // 0..1
  scores: Record<string, number>; // normalised share per language (sums to ~1 when hits exist)
  words: number;
}

export function detectLanguage(text: string, candidates: string[] = SUPPORTED_DETECT): Detection {
  const toks = tokenize(text);
  const raw: Record<string, number> = {};
  for (const l of candidates) raw[l] = 0;
  let hits = 0;
  for (const t of toks) {
    const n = owners.get(t);
    if (!n) continue;
    let any = false;
    for (const l of candidates) {
      if (lexicon[l]?.has(t)) {
        raw[l] += 1 / n;
        any = true;
      }
    }
    if (any) hits++;
  }
  for (const [l, re] of Object.entries(CHAR_HINTS)) {
    if (l in raw) {
      const m = text.toLowerCase().match(re);
      if (m) raw[l] += Math.min(m.length, 4) * 0.75;
    }
  }
  const total = Object.values(raw).reduce((a, b) => a + b, 0);
  const scores: Record<string, number> = {};
  for (const l of candidates) scores[l] = total ? raw[l] / total : 0;
  if (text.length >= 24) {
    const only = candidates.map((c) => ISO3[c]).filter(Boolean);
    if (only.length >= 2) {
      const fr = francAll(text, { only, minLength: 10 }).filter((x) => x[0] !== "und");
      if (fr.length) {
        const p = fr.map(([l, sc]) => [ISO2[l], Math.pow(sc, 6)] as [string, number]);
        const sum = p.reduce((a, b) => a + b[1], 0) || 1;
        for (const l of candidates) {
          const share = (p.find((x) => x[0] === l)?.[1] || 0) / sum;
          const fw = !total ? 1 : text.length < 60 ? 0.2 : text.length < 120 ? 0.45 : 0.65;
          scores[l] = (1 - fw) * scores[l] + fw * share;
        }
        const ranked2 = Object.entries(scores).sort((a, b) => b[1] - a[1]);
        const margin2 = ranked2[0][1] - (ranked2[1]?.[1] ?? 0);
        const len = Math.min(1, text.length / 60);
        const conf2 = Math.min(1, margin2 * 0.85 + ranked2[0][1] * 0.15) * (0.55 + 0.45 * len);
        if (margin2 < 0.12) return { lang: "und", confidence: conf2, scores, words: toks.length };
        return { lang: ranked2[0][0], confidence: conf2, scores, words: toks.length };
      }
    }
  }
  if (!total || !toks.length) return { lang: "und", confidence: 0, scores, words: toks.length };
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [best, bestShare] = ranked[0];
  const second = ranked[1]?.[1] ?? 0;
  // Evidence grows with the number of recognised words; margin measures how clear the winner is.
  const evidence = Math.min(1, (total + 0.0) / Math.max(2, Math.min(toks.length, 6) * 0.8));
  const margin = bestShare - second;
  const confidence = Math.max(0, Math.min(1, margin * 0.7 + bestShare * 0.3)) * Math.min(1, evidence + 0.15);
  if (confidence < 0.2 || margin < 0.1) return { lang: "und", confidence, scores, words: toks.length };
  return { lang: best, confidence, scores, words: toks.length };
}

/** Split text in sentence-like segments and detect each separately (mixed-language detection). */
export function segmentDetections(text: string, candidates?: string[]) {
  const segs = text
    .split(/(?<=[.!?;:])\s+|\n+|\s[|•·]\s/)
    .map((s) => s.trim())
    .filter((s) => tokenize(s).length >= 3);
  return segs.map((s) => ({ text: s, ...detectLanguage(s, candidates) }));
}

export function normalizeText(s: string): string {
  return (s || "")
    .replace(/[\u00a0\u200b]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normForCompare(s: string): string {
  return normalizeText(s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function trigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const p = `  ${s} `;
  for (let i = 0; i < p.length - 2; i++) {
    const g = p.slice(i, i + 3);
    m.set(g, (m.get(g) || 0) + 1);
  }
  return m;
}

/** Sørensen–Dice similarity over character trigrams (0..1). */
export function similarity(a: string, b: string): number {
  const x = normForCompare(a);
  const y = normForCompare(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = trigrams(x);
  const B = trigrams(y);
  let inter = 0;
  let sa = 0;
  let sb = 0;
  for (const [g, c] of A) {
    sa += c;
    const d = B.get(g);
    if (d) inter += Math.min(c, d);
  }
  for (const c of B.values()) sb += c;
  return (2 * inter) / (sa + sb);
}
