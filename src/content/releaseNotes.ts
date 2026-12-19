// What changed in each release, newest first. Shown on /uuendused, reached from
// the version under the home page.
//
// The app version is the calendar date of the last commit (scripts/app-version.mjs),
// so a release is a day. EVERY change that reaches main must add or extend the
// entry for its day here, in plain Estonian for the family, one line per change.
// src/lib/releaseNotes.test.ts fails when the newest commit is newer than the
// newest entry.

export type ReleaseNote = {
  // The app version this entry describes: 'YYYY.MM.DD'.
  version: string;
  changes: string[];
};

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '2026.12.19',
    changes: [
      'Nõrga leviga avaneb lapse leht kohe telefoni salvestatud koopiast; tähed, seeria ja tänased tegevused paistavad kohe hallilt ning värskenevad, kui ühendus vastab. Hallide tegevuste nuppe ei saa enne vajutada.',
      'Uus ühine eesmärk: Kiur ja Kirsi teevad nädalas koos 20 harjutust (kumbki vähemalt 5) ja mõlemad saavad 2 tähte. Eesmärk ja edenemine on esilehel ja lapse lehel, lapsevanem muudab numbreid Auhindade all.',
      'Koolivaheaja režiim: vaheaja nädalal kannab ühine eesmärk vaheaja nime (🎄 Jõuluvaheaeg 21.12–3.1) ja auhind on topelt.',
      'Kurb „Eile jäi harjutamata“ aken ei tule enam pärast nädalavahetust, püha, koolivaheaja päeva või seeriakaitsega kaetud päeva.',
      'Kella 17 meeldetuletus räägib koolivaheajal puhkuse häälega.',
      'Korrutusmäng: telefoni hoiule jäänud voor ei kao enam, kui server korraks vea annab või sisselogimine aegub. Voor saadetakse hiljem uuesti ja selle tähed loetakse ainult üks kord.',
      'Kui leht peaks kokku jooksma, tuleb sõbralik vealeht nupuga „Proovi uuesti“. Lapsevanem näeb Täna vaates, kui telefonides on viimase 7 päeva jooksul vigu olnud.',
      'Turvauuendused: uuem Next.js ja teised teegid; teavitusi saadetakse ainult brauserite enda teavitusteenustesse.',
      'Pere isiklikud seadistused on nüüd ainult serveris, mitte avalikus koodis.',
      'Üle 2 aasta vanade lõpetatud inglise sõnade harjutuste üksikvastused kustutatakse öösel. Tähed, seeriad, sõnade statistika ja kokkuvõtted jäävad alles.',
      'Automaatsed testid on töökindlamad.',
      'Harjutuste paneelid on nüüd kõik ühesuurused: Korrutusmängu ja Nuputamise nupud on sama kõrged ja laiad kui teised kaardid ning pikk kirjeldus mahub kahele reale.',
      'Vanem saab ette teada, kui lapsel hakkavad valmis tehtud ülesanded otsa saama: Korrutusmängu viimane maailm, inglise keele ja õpiku viimane õppetükk, Kiuri lugemisküsimused ja tekstülesanded. Vanema seade saab teate (näiteks „jäänud 5 taset, ~2 päeva praeguses tempos“) ja sama on Täna vaates kaardil „Sisu hakkab otsa saama“.',
      'Uus mäng Punktid (täpimäng ruudulisel paberil), praegu ainult vanemale testimiseks: Vanem → Täna → Punktid. Kaks pereliiget mängivad 45 × 45 laual oma telefonist, käik korraga, ja kes rohkem vastase täppe sisse piirab, võidab. Lapsed seda veel ei näe.',
      'Punktid on nüüd ka lastele: Kiuri ja Kirsi avalehe nurgas on väike Punktide nupp ja punane number näitab, mitu mängu ootab nende käiku. Vanema Täna vaates on Punktide all eraldi nupud Kaurile ja Kairile, kumbki avab mängud kohe õige inimese kohalt ja näitab samuti punast numbrit.'
    ]
  },
  {
    version: '2026.12.17',
    changes: [
      'Telefoni teavitused: lapse telefon saab kell 17 lõbusa meeldetuletuse, kui ta pole täna veel midagi harjutanud (10 erinevat sõnumit vaheldumisi).',
      'Vanema seade saab teate, kui laps märgib tehtuks kodutöö, mis vajab kinnitust, või annab ära kontrolltöö.',
      'Teavitused lülitatakse sisse igas seadmes eraldi: Vanem → Seaded → „See seade“ → „Lülita teavitused sisse“.',
      'Korrutusmäng: selgeks saanud tehe, mis hiljem valesti läheb, tuleb jälle kordamisse, ja nädala eest selgeks saanud tehteid küsitakse aeg-ajalt üle.',
      'Korrutusmäng: ilma internetita lõpetatud voor jääb telefoni hoiule ja salvestub ise, kui ühendus tagasi tuleb.',
      'Korrutusmäng: Peeglisaalis ei korrata enam sama küsimust ühes voorus, kaardi rada ei jookse enam üle tasemete nimede ja duell loetakse alati ainult üks kord.',
      'Inglise sprint: kell hakkab käima alles „Alusta“ vajutamisel ja sprindis pole enam paare, kus mõlemad pooled on sama sõna.',
      'Inglise sõnade test võtab vastu mõlemad kujud, kui sõna on kirjas nagu „I’m = I am“.',
      'Matemaatika: mustriülesannete vastusevariandid on segatud järjekorras, ilma alati vale „ei ole muster“ nuputa, ja ± nuppu näidatakse ainult siis, kui vastus võib olla miinusega.',
      'Kordamise ja „Korda eksitud sõnu“ leht näeb tühjana viisakam välja; Kaardimängu ja vanema harjutuste nimekirja nimed ei murdu telefonis enam veidralt.'
    ]
  },
  {
    version: '2026.12.16',
    changes: [
      'Korrutusmängus on kaks uut maailma pärast Draakoni lossi: Merekuninga saar (suurte arvude korrutamine ja jagamine, jäägiga jagamine) ja Tähtede kuningriik (tekstülesanded, võrdlemine ja tagurpidi mõtlemine).'
    ]
  },
  {
    version: '2026.12.15',
    changes: [
      'Uus leht „Uuendused": esilehe versiooninumbrile vajutades näed kõiki muudatusi kuupäevade kaupa.',
      'Nuputamisel on lapse lehel oma liikuv nupp: helendav matemaatikamärkide ring, mis keerleb ja sädeleb.',
      'Nuputamine: siili tee valikutes pole enam valet teed, mis läheb üle õuna, ja õige vastus pole enam tihti teine nupp.',
      'Nuputamine: mustrid, arvuread, sudoku ja „Mis ei sobi?“ lähevad mängu lõpu poole päriselt raskemaks; metsaraja vihjetes on loomade pildid.',
      'Nuputamine mahub ka väikese telefoni ekraanile ja sünkroonimise teade ei kata enam vastuseid.'
    ]
  },
  {
    version: '2026.12.14',
    changes: [
      'Kleepsualbum: kleepsu saab 1 tähe eest teisele lapsele kinkida.',
      'Inglise sõnade testi järel ja ajaloos on näha sõnad, mis läksid valesti.'
    ]
  },
  {
    version: '2026.12.10',
    changes: [
      'Seeria (🔥) loeb nüüd ainult päevi, mil päeva ülesanded said tehtud.',
      'Esileht, pood ja Kaardimängu võistlus laevad kiiremini.',
      'Tähtede kulutamine ja kingitused käivad ühe korra kaudu, nii et midagi ei lähe topelt.',
      'Koodiülevaatusest leitud neli väikest viga parandatud.'
    ]
  },
  {
    version: '2026.12.09',
    changes: [
      'Korrutusmäng: nädala väljakutse loeb ainult uusi teenitud kroone.'
    ]
  },
  {
    version: '2026.12.05',
    changes: [
      'Uus mäng Korrutusmäng: kaart maailmadega, tasemed, bossid, duellid, nädala pereväljakutse ja lapsevanema statistika. Lapsevanem lülitab selle sisse.',
      'Korrutusmängu maailmad 1–8, sh Hiiglaste mäed, Muinasjutuküla ja Draakoni loss.',
      'Korrutusmängus on Kirsi esimene sõber ükssarvik ja Kiurul rebane.',
      'Uus kleepsualbum, mida lapsed täidavad tähtede eest; perelehel on Sipsu ja Linnu ning lisandus päikesesüsteemi leht.',
      'Lapsevanem saab kleepsualbumi iga lapse jaoks eraldi sisse või välja lülitada.',
      'Uus Nuputamine: loogikaülesanded mõlemale lapsele, lapsevanem lülitab need sisse.',
      'Kordamine küsib õigesti vastatud asju uuesti 1, 3, 7 ja 21 päeva pärast, kuni need on selgeks saanud.',
      'Alla 5 küsimusega Kordamise ring annab tähti proportsionaalselt.',
      'Tunniplaani sünkroonimisel saab mõne aine vahele jätta ja kooli enda ainenimed on õiged.'
    ]
  },
  {
    version: '2026.12.04',
    changes: [
      'Laste tunnid ja kellad tulevad nüüd kooli EduPage tunniplaanist, ka koolivaheaja ümber.',
      'Kui koduserver on maas või aeglane, avaneb rakenduse salvestatud versioon.',
      'Ajalugu laeb kuu kaupa ja on kiirem.',
      'Teadmata tähed, seeria ja trofeed näidatakse kriipsuna, mitte nullina.',
      'Enne kui ülemised lingid katkestavad Kordamise, sprindi või Pilt ja sõna ringi, küsitakse üle.',
      'Kontrolltöö viimased vastused jõuavad kindlalt kohale ja tähed makstakse päeva piirangust eraldi.',
      'Kontrolltöös loetakse sidekriips ja tühik samaks ning sobib nii USA kui Briti kirjaviis.',
      'Kordamine hindab vastuseid nagu harjutus ise ja eristab õ, ä, ö ja ü.',
      'Lapsevanem näeb mõlema lapse Kaardimängu edenemist ja saab ootele jäänud harjutuse tagasi lükata.',
      'Statistika avaneb ühe puudutusega ning lapsevanema nupud ja väljad on telefonis mugavamad.',
      'Kõik aknad sulguvad Escape-klahviga ja lehekülg nende taga ei keri.',
      'Uus matemaatikaülesannete versioon, kus õige vastus ei ole alati keskmine valik.'
    ]
  },
  {
    version: '2026.12.03',
    changes: [
      'Rakendus käivitub serveri taaskäivituse järel ise uuesti.',
      'Turvaparandused serveri tarkvaras.'
    ]
  },
  {
    version: '2026.12.01',
    changes: [
      '„Koolis tulemas" jääb lapse lehel lahti.',
      'Lapsevanem saab õpiku inglise keele testi kohe avada.'
    ]
  },
  {
    version: '2026.11.28',
    changes: [
      'Kaardimängu kaardid on satelliidipildi peal ja kuulsad tipud on märgitud ▲-ga.'
    ]
  },
  {
    version: '2026.11.21',
    changes: [
      'Sõnavara nimi on nüüd English ja peatükkide nimekiri on kompaktsem; avatud on peatükk, millega Kiur parasjagu tegeleb.',
      'Iga telefon on seotud oma lapsega; teise lapse telefonis avaneb leht „see pole sinu seade".',
      'Lapse lehel on näha tulevad kontrolltööd ja kodutööd kooli infovoost.'
    ]
  },
  {
    version: '2026.11.20',
    changes: [
      'Uued inglise keele lisatestid, mis avanevad pärast peatüki sõnade testi.',
      'Kordamine küsib vigu uuesti uute numbritega ja loeb need selgeks kahe päeva jooksul.',
      'Kiuru matemaatika raskus kohandub tema tulemustega.',
      '42 uut lugemisteksti ja teemad vahelduvad igas ringis.',
      '50–74% tulemuse eest saab pool tähte ja lühikesed ringid annavad tähti proportsionaalselt.',
      'Liiga kiiresti tehtud harjutused jäävad lapsevanema otsust ootama.',
      'Lastele lihtsamad tekstid ja lapsevanemale arusaadavad põhjused.',
      'Loodusõpetuse õpiku ülesanded üle loetud ja vead parandatud.',
      'Turvalisuse parandused: sisselogimise piirang, tühistatavad sessioonid ja iga seade oma lapse küljes.'
    ]
  },
  {
    version: '2026.11.15',
    changes: [
      'Valesti läinud inglise sõnu küsitakse uuesti alles ringi lõpus.',
      'Turvaparandused serveri tarkvaras.'
    ]
  },
  {
    version: '2026.11.06',
    changes: [
      'Eluka tuba on telefonis mängimiseks ümber tehtud.'
    ]
  },
  {
    version: '2026.11.05',
    changes: [
      'Eluka demo lapsevanema seadetes: tuba täidab telefoni ekraani, päris kell, pesa ja lamp.'
    ]
  },
  {
    version: '2026.11.04',
    changes: [
      'Kaardimängu ringid on ajaloos näha.'
    ]
  },
  {
    version: '2026.10.31',
    changes: [
      'Lapsevanem saab Kaardimängu otse esilehelt mängida.',
      'Kaardimängu võistluse tulemused näidatakse igale mängijale ja viimastest päevadest tuletatakse meelde.'
    ]
  },
  {
    version: '2026.10.23',
    changes: [
      'Kaardimängu maailmakaardile lisandusid Mered: 16 merd ja lahte.',
      'Iga mängija jaoks Kaardimängu saavutuste riiul.',
      'Kaardimängu võistlusel on valitud kaardid märgitud, teised lukus ning võistluse saab tühistada ja kustutada.'
    ]
  }
];
