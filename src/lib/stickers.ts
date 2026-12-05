// The sticker album ("Kleepsualbum"): a fun place to spend stars inside the
// app, next to the parent-run shop. Plain data, shared by the server (which
// picks and stores stickers) and the album page (which draws the slots).
//
// A sticker is never a duplicate: a child chooses an album page and buys a
// sticker for it, and the server picks one of that page's missing stickers.
// Each page has one golden sticker, which is rarer than the others, so it
// usually turns up near the end of a page.
//
// Ids are stored in the database. Never rename or reuse one; to retire a
// sticker, leave its id here.

export const STICKER_PRICE_STARS = 3;

// How much more likely an ordinary sticker is to be picked than the golden one.
export const ORDINARY_STICKER_WEIGHT = 3;
export const GOLDEN_STICKER_WEIGHT = 1;

export type Sticker = {
  id: string;
  emoji: string;
  name: string;
  fact: string;
  golden?: boolean;
  // A picture under public/ (e.g. '/stickers/sipsu.svg'), drawn instead of the
  // emoji. The emoji stays as the fallback and for text such as the purchase
  // title.
  image?: string;
};

export type StickerPage = {
  id: string;
  emoji: string;
  title: string;
  stickers: readonly Sticker[];
  // The family's own page: drawn with a warmer frame and not bound to the
  // usual eight stickers with one golden.
  family?: boolean;
};

export const STICKER_PAGES: readonly StickerPage[] = [
  {
    // Our own pets (KO, 05.12): cartoon stickers drawn from the family's
    // photos, two of each.
    id: 'pere',
    emoji: '🏡',
    title: 'Meie pere',
    family: true,
    stickers: [
      { id: 'pere-sipsu', emoji: '🐈', name: 'Sipsu', fact: 'Sipsu on meie pere kass.', image: '/stickers/sipsu.svg' },
      { id: 'pere-linnu', emoji: '🐕', name: 'Linnu', fact: 'Linnu on meie pere koer.', image: '/stickers/linnu.svg' },
      { id: 'pere-sipsu-naugub', emoji: '🐈', name: 'Sipsu näugub', fact: 'Sipsu ütleb: mjäuu! Kassid näuguvad, et inimesega rääkida.', image: '/stickers/sipsu-naugub.svg' },
      { id: 'pere-linnu-roomus', emoji: '🐕', name: 'Rõõmus Linnu', fact: 'Kui koer on rõõmus, liputab ta saba.', image: '/stickers/linnu-roomus.svg' }
    ]
  },
  {
    id: 'mets',
    emoji: '🌲',
    title: 'Eesti mets',
    stickers: [
      { id: 'mets-rebane', emoji: '🦊', name: 'Rebane', fact: 'Rebane kuuleb hiire krabinat isegi paksu lume all.' },
      { id: 'mets-siil', emoji: '🦔', name: 'Siil', fact: 'Siil magab terve talve talveunes.' },
      { id: 'mets-orav', emoji: '🐿️', name: 'Orav', fact: 'Orav peidab sügisel pähkleid ja käbisid talveks ära.' },
      { id: 'mets-kakk', emoji: '🦉', name: 'Kakk', fact: 'Kakk saab oma pead pöörata peaaegu selja taha.' },
      { id: 'mets-hunt', emoji: '🐺', name: 'Hunt', fact: 'Hundid elavad ja käivad jahil koos karjas.' },
      { id: 'mets-poder', emoji: '🫎', name: 'Põder', fact: 'Põder on Eesti metsa suurim loom. Isasel kasvavad igal aastal uued sarved.' },
      { id: 'mets-mager', emoji: '🦡', name: 'Mäger', fact: 'Mäger kaevab maa alla pikkade käikudega kodu.' },
      { id: 'mets-karu', emoji: '🐻', name: 'Pruunkaru', fact: 'Pruunkaru on Eesti suurim kiskja. Talvel magab ta koopas.', golden: true }
    ]
  },
  {
    id: 'meri',
    emoji: '🌊',
    title: 'Meri',
    stickers: [
      { id: 'meri-huljes', emoji: '🦭', name: 'Hüljes', fact: 'Hallhüljes ja viigerhüljes elavad ka Eesti ranniku lähedal.' },
      { id: 'meri-delfiin', emoji: '🐬', name: 'Delfiin', fact: 'Delfiin magab nii, et pool ajust puhkab ja teine pool on ärkvel.' },
      { id: 'meri-kaheksajalg', emoji: '🐙', name: 'Kaheksajalg', fact: 'Kaheksajalal on kolm südant ja sinine veri.' },
      { id: 'meri-krabi', emoji: '🦀', name: 'Krabi', fact: 'Krabi kõnnib tavaliselt külg ees.' },
      { id: 'meri-kilpkonn', emoji: '🐢', name: 'Merikilpkonn', fact: 'Merikilpkonn munib oma munad ranna liiva sisse.' },
      { id: 'meri-hai', emoji: '🦈', name: 'Hai', fact: 'Haile kasvavad kogu elu uued hambad vanade asemele.' },
      { id: 'meri-meduus', emoji: '🪼', name: 'Meduus', fact: 'Meduusil ei ole aju ega südant.' },
      { id: 'meri-vaal', emoji: '🐋', name: 'Sinivaal', fact: 'Sinivaal on kõige suurem loom, kes Maal kunagi elanud on.', golden: true }
    ]
  },
  {
    id: 'linnud',
    emoji: '🪶',
    title: 'Linnud',
    stickers: [
      { id: 'linnud-luik', emoji: '🦢', name: 'Luik', fact: 'Luiged elavad sageli sama kaaslasega terve elu.' },
      { id: 'linnud-part', emoji: '🦆', name: 'Part', fact: 'Pardi suled on kaetud õliga, nii et vesi neid läbi ei leota.' },
      { id: 'linnud-hani', emoji: '🪿', name: 'Hani', fact: 'Haned lendavad sügisel lõunasse V-kujulises rivis.' },
      { id: 'linnud-kotkas', emoji: '🦅', name: 'Kotkas', fact: 'Kotkas näeb saaki väga kaugelt, palju paremini kui inimene.' },
      { id: 'linnud-pingviin', emoji: '🐧', name: 'Pingviin', fact: 'Pingviin ei oska lennata, aga ujub väga hästi.' },
      { id: 'linnud-papagoi', emoji: '🦜', name: 'Papagoi', fact: 'Mõni papagoi oskab inimese sõnu järele korrata.' },
      { id: 'linnud-flamingo', emoji: '🦩', name: 'Flamingo', fact: 'Flamingo on roosa, sest ta sööb roosasid krevette ja vetikaid.' },
      { id: 'linnud-paasuke', emoji: '🐦', name: 'Suitsupääsuke', fact: 'Suitsupääsuke on Eesti rahvuslind.', golden: true }
    ]
  },
  {
    id: 'pisielukad',
    emoji: '🐞',
    title: 'Pisielukad',
    stickers: [
      { id: 'pisi-mesilane', emoji: '🐝', name: 'Mesilane', fact: 'Mesilased teevad õite nektarist mett.' },
      { id: 'pisi-lepatriinu', emoji: '🐞', name: 'Lepatriinu', fact: 'Lepatriinu sööb lehetäisid ja kaitseb nii aias taimi.' },
      { id: 'pisi-sipelgas', emoji: '🐜', name: 'Sipelgas', fact: 'Sipelgas suudab kanda asju, mis on temast endast palju raskemad.' },
      { id: 'pisi-tigu', emoji: '🐌', name: 'Tigu', fact: 'Tigu kannab oma maja kogu aeg seljas.' },
      { id: 'pisi-amblik', emoji: '🕷️', name: 'Ämblik', fact: 'Ämblikul on kaheksa jalga, seega ei ole ta putukas.' },
      { id: 'pisi-roovik', emoji: '🐛', name: 'Röövik', fact: 'Röövik sööb nii palju, et vahetab kasvades mitu korda nahka.' },
      { id: 'pisi-rohutirts', emoji: '🦗', name: 'Rohutirts', fact: 'Rohutirts siristab, kui hõõrub jalgu vastu tiibu.' },
      { id: 'pisi-liblikas', emoji: '🦋', name: 'Liblikas', fact: 'Iga liblikas on enne olnud röövik ja siis nukk.', golden: true }
    ]
  },
  {
    id: 'kaugemaad',
    emoji: '🌍',
    title: 'Kaugete maade loomad',
    stickers: [
      { id: 'kauge-elevant', emoji: '🐘', name: 'Elevant', fact: 'Elevant on kõige suurem maismaaloom.' },
      { id: 'kauge-kaelkirjak', emoji: '🦒', name: 'Kaelkirjak', fact: 'Kaelkirjak on maailma kõige pikem loom.' },
      { id: 'kauge-sebra', emoji: '🦓', name: 'Sebra', fact: 'Igal sebral on oma triibumuster, nagu inimesel sõrmejälg.' },
      { id: 'kauge-joehobu', emoji: '🦛', name: 'Jõehobu', fact: 'Jõehobu veedab päeva vees, et tema nahk ei kuivaks.' },
      { id: 'kauge-ahv', emoji: '🐒', name: 'Ahv', fact: 'Mõni ahv oskab sabaga oksast kinni hoida.' },
      { id: 'kauge-krokodill', emoji: '🐊', name: 'Krokodill', fact: 'Krokodillide eellased elasid juba dinosauruste ajal.' },
      { id: 'kauge-kanguru', emoji: '🦘', name: 'Känguru', fact: 'Känguru beebi kasvab ema kõhukotis.' },
      { id: 'kauge-lovi', emoji: '🦁', name: 'Lõvi', fact: 'Lõvid elavad perekarjas ja magavad suure osa päevast.', golden: true }
    ]
  },
  {
    id: 'kosmos',
    emoji: '🚀',
    title: 'Kosmos',
    stickers: [
      { id: 'kosmos-paike', emoji: '☀️', name: 'Päike', fact: 'Päike on täht. Tema sisse mahuks üle miljoni Maa.' },
      { id: 'kosmos-kuu', emoji: '🌙', name: 'Kuu', fact: 'Kuu peal on käinud 12 inimest.' },
      { id: 'kosmos-komeet', emoji: '☄️', name: 'Komeet', fact: 'Komeet on jääst ja tolmust kamakas. Päikese lähedal kasvab tal pikk saba.' },
      { id: 'kosmos-rakett', emoji: '🚀', name: 'Rakett', fact: 'Esimene inimene lendas raketiga kosmosesse 1961. aastal.' },
      { id: 'kosmos-astronaut', emoji: '🧑‍🚀', name: 'Astronaut', fact: 'Kosmosejaamas elavad astronaudid korraga mitu kuud.' },
      { id: 'kosmos-satelliit', emoji: '🛰️', name: 'Satelliit', fact: 'Eesti esimene satelliit ESTCube-1 lendas kosmosesse 2013. aastal.' },
      { id: 'kosmos-teleskoop', emoji: '🔭', name: 'Teleskoop', fact: 'Teleskoobiga saab vaadata kaugeid tähti ja planeete.' },
      { id: 'kosmos-linnutee', emoji: '🌌', name: 'Linnutee', fact: 'Meie Päike on üks miljarditest tähtedest Linnuteel.', golden: true }
    ]
  },
  {
    // The eight planets in order from the Sun (KO, 05.12). Drawn as SVG, as
    // only Earth and Saturn have an emoji. The Maa and Saturn ids are kept from
    // when they were on the Kosmos page.
    id: 'planeedid',
    emoji: '🪐',
    title: 'Päikesesüsteem',
    stickers: [
      { id: 'planeet-merkuur', emoji: '🪨', name: 'Merkuur', fact: 'Merkuur on Päikesele kõige lähem ja kõige väiksem planeet.', image: '/stickers/merkuur.svg' },
      { id: 'planeet-veenus', emoji: '🟡', name: 'Veenus', fact: 'Veenus on kõige kuumem planeet, kuigi Merkuur on Päikesele lähemal.', image: '/stickers/veenus.svg' },
      { id: 'kosmos-maa', emoji: '🌍', name: 'Maa', fact: 'Maa teeb ühe tiiru ümber Päikese ühe aastaga.', image: '/stickers/maa.svg' },
      { id: 'planeet-marss', emoji: '🔴', name: 'Marss', fact: 'Marssi kutsutakse punaseks planeediks, sest tema pinnas on roostene.', image: '/stickers/marss.svg' },
      { id: 'planeet-jupiter', emoji: '🟠', name: 'Jupiter', fact: 'Jupiter on suurim planeet. Tema punane laik on suurem kui Maa.', image: '/stickers/jupiter.svg' },
      { id: 'kosmos-saturn', emoji: '🪐', name: 'Saturn', fact: 'Saturni ümber on rõngad, mis on tehtud jääst ja kividest.', golden: true, image: '/stickers/saturn.svg' },
      { id: 'planeet-uraan', emoji: '🔵', name: 'Uraan', fact: 'Uraan pöörleb külili, nagu veerev pall.', image: '/stickers/uraan.svg' },
      { id: 'planeet-neptuun', emoji: '🔵', name: 'Neptuun', fact: 'Neptuun on Päikesest kõige kaugemal ja seal puhuvad kõige tugevamad tuuled.', image: '/stickers/neptuun.svg' }
    ]
  },
  {
    id: 'riigid',
    emoji: '🗺️',
    title: 'Maailma riigid',
    stickers: [
      { id: 'riik-soome', emoji: '🇫🇮', name: 'Soome', fact: 'Soomes on rohkem kui 180 000 järve.' },
      { id: 'riik-lati', emoji: '🇱🇻', name: 'Läti', fact: 'Läti on Eesti lõunanaaber. Pealinn on Riia.' },
      { id: 'riik-rootsi', emoji: '🇸🇪', name: 'Rootsi', fact: 'Rootsi pealinn Stockholm on ehitatud neljateistkümnele saarele.' },
      { id: 'riik-jaapan', emoji: '🇯🇵', name: 'Jaapan', fact: 'Jaapan koosneb tuhandetest saartest.' },
      { id: 'riik-brasiilia', emoji: '🇧🇷', name: 'Brasiilia', fact: 'Suur osa Amazonase vihmametsast kasvab Brasiilias.' },
      { id: 'riik-egiptus', emoji: '🇪🇬', name: 'Egiptus', fact: 'Egiptuse püramiidid on üle 4000 aasta vanad.' },
      { id: 'riik-austraalia', emoji: '🇦🇺', name: 'Austraalia', fact: 'Austraalia on korraga nii riik kui ka manner.' },
      { id: 'riik-eesti', emoji: '🇪🇪', name: 'Eesti', fact: 'Eesti lipp on sinine, must ja valge. Pealinn on Tallinn.', golden: true }
    ]
  }
];

export const ALL_STICKERS: readonly Sticker[] = STICKER_PAGES.flatMap((page) => page.stickers);

const STICKER_BY_ID = new Map(ALL_STICKERS.map((sticker) => [sticker.id, sticker]));
const PAGE_BY_STICKER = new Map(STICKER_PAGES.flatMap((page) => page.stickers.map((sticker) => [sticker.id, page] as const)));

export function stickerById(id: string) {
  return STICKER_BY_ID.get(id) ?? null;
}

export function pageById(id: string) {
  return STICKER_PAGES.find((page) => page.id === id) ?? null;
}

export function pageOfSticker(id: string) {
  return PAGE_BY_STICKER.get(id) ?? null;
}

// Weighted pick among `missing`; `roll` is a number in [0, 1).
export function pickSticker(missing: readonly Sticker[], roll: number): Sticker | null {
  if (missing.length === 0) return null;
  const weight = (sticker: Sticker) => (sticker.golden ? GOLDEN_STICKER_WEIGHT : ORDINARY_STICKER_WEIGHT);
  const total = missing.reduce((sum, sticker) => sum + weight(sticker), 0);
  let left = Math.min(Math.max(roll, 0), 0.999999) * total;
  for (const sticker of missing) {
    left -= weight(sticker);
    if (left < 0) return sticker;
  }
  return missing[missing.length - 1];
}
