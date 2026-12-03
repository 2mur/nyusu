// Geographic resolver mapping entities, leaders, militaries, markets, and regions
// onto canonical country anchors [longitude, latitude] for the Earth SVG map.

export const COUNTRY_ANCHORS = {
  'United States':    { name: 'United States',    coords: [-98.5, 39.8] },
  'Canada':           { name: 'Canada',           coords: [-106.3, 56.1] },
  'Mexico':           { name: 'Mexico',           coords: [-102.5, 23.6] },
  'Brazil':           { name: 'Brazil',           coords: [-51.9, -14.2] },
  'El Salvador':      { name: 'El Salvador',      coords: [-88.9, 13.8] },
  'Venezuela':        { name: 'Venezuela',        coords: [-66.6, 6.4] },
  'United Kingdom':   { name: 'United Kingdom',   coords: [-2.5, 54.0] },
  'Ireland':          { name: 'Ireland',          coords: [-8.2, 53.4] },
  'France':           { name: 'France',           coords: [2.2, 46.2] },
  'Germany':          { name: 'Germany',          coords: [10.4, 51.2] },
  'European Union':   { name: 'European Union',   coords: [4.4, 50.8] },
  'Switzerland':      { name: 'Switzerland',      coords: [8.2, 46.8] },
  'Italy':            { name: 'Italy',            coords: [12.6, 41.9] },
  'Spain':            { name: 'Spain',            coords: [-3.7, 40.4] },
  'Poland':           { name: 'Poland',           coords: [19.1, 52.1] },
  'Romania':          { name: 'Romania',          coords: [24.9, 45.9] },
  'Estonia':          { name: 'Estonia',          coords: [25.0, 58.6] },
  'Norway':           { name: 'Norway',           coords: [8.5, 61.5] },
  'Sweden':           { name: 'Sweden',           coords: [18.6, 60.1] },
  'Finland':          { name: 'Finland',          coords: [25.7, 61.9] },
  'Ukraine':          { name: 'Ukraine',          coords: [31.2, 48.4] },
  'Russia':           { name: 'Russia',           coords: [94.0, 61.5] },
  'Turkey':           { name: 'Turkey',           coords: [35.2, 39.0] },
  'Israel':           { name: 'Israel',           coords: [34.8, 31.5] },
  'Lebanon':          { name: 'Lebanon',          coords: [35.8, 33.9] },
  'Syria':            { name: 'Syria',            coords: [38.9, 34.8] },
  'Iraq':             { name: 'Iraq',             coords: [43.7, 33.2] },
  'Iran':             { name: 'Iran',             coords: [53.7, 32.4] },
  'Strait of Hormuz': { name: 'Strait of Hormuz', coords: [56.3, 26.5] },
  'Saudi Arabia':     { name: 'Saudi Arabia',     coords: [45.1, 23.9] },
  'Yemen':            { name: 'Yemen',            coords: [48.5, 15.6] },
  'Egypt':            { name: 'Egypt',            coords: [30.8, 26.8] },
  'Afghanistan':      { name: 'Afghanistan',      coords: [67.7, 33.9] },
  'Pakistan':         { name: 'Pakistan',         coords: [69.3, 30.4] },
  'India':            { name: 'India',            coords: [78.9, 21.1] },
  'China':            { name: 'China',            coords: [104.2, 35.9] },
  'Taiwan':           { name: 'Taiwan',           coords: [121.0, 23.7] },
  'Japan':            { name: 'Japan',            coords: [138.3, 36.2] },
  'North Korea':      { name: 'North Korea',      coords: [127.5, 40.3] },
  'South Korea':      { name: 'South Korea',      coords: [127.8, 35.9] },
  'Australia':        { name: 'Australia',        coords: [133.8, -25.3] },
  'South Africa':     { name: 'South Africa',     coords: [22.9, -30.6] },
  'Jamaica':          { name: 'Jamaica',          coords: [-77.3, 18.1] },
  'Global Markets':   { name: 'Global Markets',   coords: [-0.1, 51.5] },
};

// Ordered matching rules (specific places/people/institutions -> canonical country anchor)
const GEO_RULES = [
  [/\b(strait|hormuz|chokepoint|maritime|persian gulf|red sea)\b/i, 'Strait of Hormuz'],
  [/\b(iran|iranian|tehran|rial|irgc|khamenei)\b/i, 'Iran'],
  [/\b(israel|israeli|gaza|netanyahu|idf|tel aviv|jerusalem|hamas|west bank|eisenkot)\b/i, 'Israel'],
  [/\b(lebanon|beirut|hezbollah)\b/i, 'Lebanon'],
  [/\b(syria|damascus)\b/i, 'Syria'],
  [/\b(iraq|baghdad)\b/i, 'Iraq'],
  [/\b(saudi|riyadh|opec)\b/i, 'Saudi Arabia'],
  [/\b(yemen|houthi)\b/i, 'Yemen'],
  [/\b(egypt|cairo|suez)\b/i, 'Egypt'],
  [/\b(ukraine|ukrainian|kyiv|zelensk|donbas|crimea)\b/i, 'Ukraine'],
  [/\b(russia|russian|moscow|kremlin|putin|wagner)\b/i, 'Russia'],
  [/\b(north korea|pyongyang|kim jong)\b/i, 'North Korea'],
  [/\b(south korea|seoul)\b/i, 'South Korea'],
  [/\b(taiwan|taipei|first island chain|indo-pacific)\b/i, 'Taiwan'],
  [/\b(china|chinese|beijing|xi jinping|pla|yuan|rare-earth|shanghai|hong kong)\b/i, 'China'],
  [/\b(japan|tokyo|yen|boj|nikkei)\b/i, 'Japan'],
  [/\b(india|new delhi|modi|rupee)\b/i, 'India'],
  [/\b(pakistan|islamabad)\b/i, 'Pakistan'],
  [/\b(afghanistan|kabul|taliban)\b/i, 'Afghanistan'],
  [/\b(australia|canberra|aukus)\b/i, 'Australia'],
  [/\b(turkey|turkish|ankara|erdogan)\b/i, 'Turkey'],
  [/\b(poland|warsaw)\b/i, 'Poland'],
  [/\b(romania|bucharest)\b/i, 'Romania'],
  [/\b(estonia|tallinn|baltic)\b/i, 'Estonia'],
  [/\b(norway|oslo|northern corridor|arctic)\b/i, 'Norway'],
  [/\b(sweden|stockholm)\b/i, 'Sweden'],
  [/\b(finland|helsinki)\b/i, 'Finland'],
  [/\b(germany|berlin|bundesbank|frankfurt)\b/i, 'Germany'],
  [/\b(france|paris|macron)\b/i, 'France'],
  [/\b(italy|rome)\b/i, 'Italy'],
  [/\b(spain|madrid)\b/i, 'Spain'],
  [/\b(switzerland|geneva|basel|bis|neutral mediator|gold bullion|central bank|swaps?)\b/i, 'Switzerland'],
  [/\b(europe|european|eu|brussels|nato|ecb|eastern theater|air shield)\b/i, 'European Union'],
  [/\b(uk|britain|british|london|starmer|farage|monarchy|prince william|manchester|dwp|england|boe|ftse)\b/i, 'United Kingdom'],
  [/\b(ireland|irish|dublin)\b/i, 'Ireland'],
  [/\b(canada|canadian|ottawa)\b/i, 'Canada'],
  [/\b(mexico|mexican)\b/i, 'Mexico'],
  [/\b(el salvador|bukele)\b/i, 'El Salvador'],
  [/\b(jamaica|kingston)\b/i, 'Jamaica'],
  [/\b(brazil|brasilia)\b/i, 'Brazil'],
  [/\b(venezuela|caracas)\b/i, 'Venezuela'],
  [/\b(south africa|pretoria|brics)\b/i, 'South Africa'],
  [/\b(u\.?s\.?a?\.?|united states|america|american|washington|pentagon|congress|senate|white house|trump|vance|biden|state department|fed|federal reserve|treasur|wall street|sec|imf|world bank|starlink|jensen huang|nvidia|gop|democratic|fbi|ice|gao|louisiana|texas|private credit|sovereign bond|tariff|dollar|allied naval)\b/i, 'United States'],
];

const FALLBACK_HUBS = [
  'United States',
  'European Union',
  'United Kingdom',
  'China',
  'Russia',
  'Switzerland',
  'Japan',
  'Israel',
];

function hashString(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

function matchTextToCountry(text = '') {
  if (!text) return null;
  for (const [pattern, countryKey] of GEO_RULES) {
    if (pattern.test(text)) return countryKey;
  }
  return null;
}

/**
 * Resolve an entity node to a canonical country anchor on Earth.
 * Priority: explicit node.country -> node.id -> article context (title + summary) -> deterministic hub.
 */
export function resolveEntityCountry(node, articleContextText = '') {
  if (node?.country && COUNTRY_ANCHORS[node.country]) {
    return COUNTRY_ANCHORS[node.country];
  }
  const direct = matchTextToCountry(node?.id || '');
  if (direct && COUNTRY_ANCHORS[direct]) {
    return COUNTRY_ANCHORS[direct];
  }
  const fromContext = matchTextToCountry(articleContextText);
  if (fromContext && COUNTRY_ANCHORS[fromContext]) {
    return COUNTRY_ANCHORS[fromContext];
  }
  const hubKey = FALLBACK_HUBS[hashString(node?.id || 'entity') % FALLBACK_HUBS.length];
  return COUNTRY_ANCHORS[hubKey];
}
