export type CatalogusRegel = { product: string; categorie: string; hoeveelheid: number; eenheid: string };

const BRON = `
0,5 liter potten|Verpakking (per doos)|325|stuks
4-vaks draagtrays krimp (artP89788)|Verpakking (per doos)|110|stuks
aardbei|Schepijs|5|liter
aardbei suikervrij|Suikervrij ijs (per doos)|2.5|liter
Aardbeien|Toppings (per can)|6|kilo
after 8|Speciaal ijs|5|liter
amarena|Schepijs|5|liter
American Cookie bake off|Diepvries gebak (per doos)|1|doos
Appeltaart|Speciaal ijs|5|liter
Baklava|Speciaal ijs|5|liter
banaan|Schepijs|5|liter
banaan|Toppings (per doos)|6|kilo
Bewegwijzeringstickers|Marketing|1|stuks
bloed sinaasappel|Speciaal ijs|5|liter
Boldeksel (art78324)|Verpakking (per doos)|1|doos
bosbes|Speciaal ijs|5|liter
bosbes|Schepijs|5|liter
boterbabbelaar|Speciaal ijs|5|liter
bounty|Speciaal ijs|5|liter
caramel|Schepijs|5|liter
caramel|Toppings (per can)|6|kilo
caramel zeezout art 30541|Pinda rots (per doos)|3|kilo
chocolade|Schepijs|5|liter
Chocolade kruidnoot|Speciaal ijs|5|liter
chocolade suikervrij|Suikervrij ijs (per doos)|2.5|liter
CIP 700 (per can)|CIP 700|20|kilo
citroen|Schepijs|5|liter
Citroencake|Speciaal ijs|5|liter
Clevers beker klein (9oz art33612)|Verpakking (per doos)|1|doos
Clevers beker middel (12oz art33613)|Verpakking (per doos)|1|doos
Clevers Lepels 16 cm (art 34376)|IJslepels/rietjes|2000|stuks
Clevers servetten Art 34338|Verpakking (per doos)|2500|stuks
cookies|Schepijs|5|liter
cookies|IJstaartje|1|stuks
crocantino|Schepijs|5|liter
dark cookies|Schepijs|5|liter
Deksel plat (art80142)|Verpakking (per doos)|1|doos
Don vito|Schepijs|5|liter
ferrero|Speciaal ijs|5|liter
framboos|Schepijs|5|liter
Griekse yoghurt honing/karamel|Speciaal ijs|5|liter
griekse yoghurt stracciatella kers|Speciaal ijs|5|liter
hazelnoot|Schepijs|5|liter
Hazelnoot Blond|Speciaal ijs|5|liter
hazelnoot praline|Schepijs|5|liter
hazelnoot suikervrij|Suikervrij ijs (per doos)|2.5|liter
insteekmapjes (500 stuks)|Tegoedbonnen|1|doos
kaneel|Schepijs|5|liter
Kersen Bastogne|Speciaal ijs|5|liter
kinder chocolade|Speciaal ijs|5|liter
koffie|Schepijs|5|liter
koffie|Likeuren ijsvogel (per doos)|6|fles
koffie alcohol vrij|Likeuren ijsvogel (per doos)|6|fles
Koffie caramelcookie|Speciaal ijs|5|liter
Kokos|Speciaal ijs|5|liter
kokos ananas|Speciaal ijs|5|liter
Kokos/amandel|Speciaal ijs|5|liter
kwark framboos|Speciaal ijs|5|liter
Kwark perzik/sinaasappel|Speciaal ijs|5|liter
Kwark stracciatella sinaasappel|Speciaal ijs|5|liter
Lemoncookies|Speciaal ijs|5|liter
Limburgse knapkoek (12 zk per doos)|Decoratie ijscoupes (per doos)|1|verpakking
limoncello|Speciaal ijs|5|liter
Luxe hoorn smartie art 11243 (105 per doos)|Koekjes (per doos)|1|doos
luxe hoorn strawberry art 11244 (90 per doos)|Koekjes (per doos)|1|doos
malaga|Schepijs|5|liter
mango|Schepijs|5|liter
Mango thaise basilicum|Speciaal ijs|5|liter
Mango thaise bassilicum|Speciaal ijs|5|liter
melk chocolade art 30631|Pinda rots (per doos)|4|kilo
meloen|Speciaal ijs|5|liter
mokka|Toppings (per doos)|6|kilo
notenmix|Clevers notenmix (per doos)|10|kilo
Oranje afkoeler|Speciaal ijs|5|liter
Oublie hoorn clevers art 0041539 (240 per doos)|Koekjes (per doos)|1|doos
passievrucht|Schepijs|5|liter
Pecan Karamel|Speciaal ijs|5|liter
progres|IJstaartje|1|stuks
rood fruit|Schepijs|5|liter
Signing kleine ijsvtirine|Marketing|1|stuks
Slagroom|Slagroom (per doos)|10|liter
smurf|Schepijs|5|liter
snickers|Speciaal ijs|5|liter
Softijs BIB|Softijs (per doos)|11|kilo
softijs.|Softijs (per doos)|14|kilo
Solero|Speciaal ijs|5|liter
speculoos|Schepijs|5|liter
speculoos|IJstaartje|1|stuks
stracciatella|Schepijs|5|liter
Stroopwafel|Speciaal ijs|5|liter
Tegoedbon streng (500 stuks)|Tegoedbonnen|1|doos
thee alcohol vrij|Likeuren ijsvogel (per doos)|6|fles
tiramisu|Speciaal ijs|5|liter
truffel|Schepijs|5|liter
vanille|Schepijs|5|liter
walnoot|Schepijs|5|liter
Witte choc-o-nut art 0025091|Toppings (per doos)|6|kilo
witte chocolade/aardbei|Speciaal ijs|5|liter
Witte chocolade/framboos|Speciaal ijs|5|liter
Witte chocolade/passievrucht|Speciaal ijs|5|liter
witte chocolade/pistache|Schepijs|5|liter
Witte chocolade/pistache|IJstaartje|1|stuks
yoghurt|Schepijs|5|liter
Yoghurt abrikoos|Speciaal ijs|5|liter
yoghurt amarena|Speciaal ijs|5|liter
Yoghurt limoen vlierbloesem|Speciaal ijs|5|liter
yoghurt mango|Speciaal ijs|5|liter
yoghurt/aardbeien|Schepijs|5|liter
yoghurt/bosvrucht|IJstaartje|1|stuks
yoghurt/bosvruchten|Schepijs|5|liter
Zomerfris|Speciaal ijs|5|liter
`.trim();

export const PRODUCT_CATALOGUS: CatalogusRegel[] = BRON.split("\n").map((regel) => {
  const [product, categorie, hoeveelheid, eenheid] = regel.split("|");
  return { product, categorie, hoeveelheid: Number(hoeveelheid), eenheid };
});
