// Domain-tuned gothic CRT vector artwork (Red = Geopolitics / Light, Blue = Finance / L)
const makeTerminalSvg = (code, theater, accentHex, sigilPath) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
    <defs>
      <radialGradient id="bg" cx="50%" cy="44%" r="58%">
        <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.18"/>
        <stop offset="60%" stop-color="#060608" stop-opacity="0.96"/>
        <stop offset="100%" stop-color="#000000"/>
      </radialGradient>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.055)" stroke-width="1"/>
      </pattern>
      <pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse">
        <rect width="4" height="1" y="3" fill="rgba(0,0,0,0.4)"/>
      </pattern>
    </defs>
    <rect width="800" height="800" fill="url(#bg)"/>
    <rect width="800" height="800" fill="url(#grid)"/>
    <rect x="24" y="24" width="752" height="752" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
    <rect x="36" y="36" width="728" height="728" fill="none" stroke="${accentHex}" stroke-opacity="0.45" stroke-width="1"/>
    <circle cx="400" cy="380" r="215" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1" stroke-dasharray="3 6"/>
    <circle cx="400" cy="380" r="145" fill="none" stroke="${accentHex}" stroke-opacity="0.55" stroke-width="1.2"/>
    <line x1="70" y1="380" x2="730" y2="380" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
    <line x1="400" y1="70" x2="400" y2="690" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
    ${sigilPath}
    <text x="58" y="82" fill="${accentHex}" font-family="monospace" font-size="18" letter-spacing="4">${code}</text>
    <text x="58" y="738" fill="#b4b4bc" font-family="monospace" font-size="14" letter-spacing="3">${theater}</text>
    <text x="742" y="738" text-anchor="end" fill="#6e6e78" font-family="monospace" font-size="13" letter-spacing="2">CRT_CAPTURE // DEMO</text>
    <rect width="800" height="800" fill="url(#scan)"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

export function buildDemoDataset(todayStr, yesterdayStr) {
  return {
    [todayStr]: [
      // ===================== GEOPOLITICS (RED / LIGHT) =====================
      {
        id: 'demo-geo-strait',
        cluster_id: 'GEO-01A9',
        domain: 'geopolitics',
        date: todayStr,
        title: 'Coalition Destroyers Reposition Along Maritime Chokepoint After Coastal Radar Locks',
        historical_parallel: 'Peloponnesian Chokepoint Deterrence & Athenian Naval Hegemony',
        summary:
          'Allied maritime commands deployed additional guided-missile destroyers across critical transit straits following overnight drone shadowing and coastal fire-control radar locks. Regional ministries issued competing sovereignty warnings as naval patrols shifted to continuous escort posture.',
        matched_quote:
          'The art of war teaches us to rely not on the likelihood of the enemy not coming, but on our own readiness to receive him; not on the chance of his not attacking, but rather on the fact that we have made our position unassailable.',
        source_material: 'Sun Tzu — The Art of War',
        analysis:
          'Visible forward naval positioning reflects classical deterrence doctrine: denying an adversary cheap asymmetric disruption by raising the threshold for escalation. Just as Athens secured the Hellespont grain corridor through constant fleet presence rather than reactive sorties, modern maritime powers project permanence to keep chokepoints open.',
        image_url: makeTerminalSvg(
          'CASE // GEO-01A9',
          'SECTOR // MARITIME CHOKEPOINT',
          '#ff4242',
          `<path d="M400 185 L525 380 L400 575 L275 380 Z" fill="rgba(255,66,66,0.12)" stroke="#f2f2f4" stroke-width="1.4"/>
           <path d="M400 245 L475 380 L400 515 L325 380 Z" fill="none" stroke="#ff4242" stroke-width="2"/>
           <circle cx="400" cy="380" r="12" fill="#ff4242"/>`
        ),
        graph: {
          nodes: [
            { id: 'Allied Naval Command', label: 'Military', country: 'United States' },
            { id: 'Strait Chokepoint', label: 'Location', country: 'Strait of Hormuz' },
            { id: 'Coastal Missile Batteries', label: 'Military', country: 'Iran' },
            { id: 'Regional Ministries', label: 'State', country: 'Iran' },
            { id: 'Escort Convoy', label: 'Event', country: 'Strait of Hormuz' },
          ],
          edges: [
            { source: 'Allied Naval Command', target: 'Strait Chokepoint', relation: 'deploys destroyers' },
            { source: 'Coastal Missile Batteries', target: 'Allied Naval Command', relation: 'locks radar onto' },
            { source: 'Allied Naval Command', target: 'Escort Convoy', relation: 'initiates' },
            { source: 'Regional Ministries', target: 'Allied Naval Command', relation: 'issues warnings' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Allied Naval Command', text: 'Allied Naval Command has mobilized additional guided-missile destroyers.' },
          { type: 'subject_b', entity_id: 'Strait Chokepoint', text: 'Their focus locks onto the Strait Chokepoint along the Hormuz corridor.' },
          { type: 'action', source: 'Allied Naval Command', target: 'Strait Chokepoint', edge_label: 'deploys destroyers', text: 'Allied Naval Command deploys destroyers into continuous escort posture after overnight radar locks.' },
          { type: 'context', text: 'Regional ministries issued competing sovereignty warnings as maritime deterrence escalates.' },
        ],
      },
      {
        id: 'demo-geo-airshield',
        cluster_id: 'GEO-02F4',
        domain: 'geopolitics',
        date: todayStr,
        title: 'European Defense Ministries Unify Radar Grid After Long-Range Infrastructure Strikes',
        historical_parallel: 'Warring States Unified Signal & Coalition Command Doctrine',
        summary:
          'Following coordinated nocturnal strikes on eastern energy substations, European defense ministries ratified an integrated radar-sharing and interceptor procurement pact, pledging to double surface-to-air munitions production within eighteen months.',
        matched_quote:
          'In general, to command a large force is the same as to command a few; it is a matter of dividing up their numbers and using signals and banners to direct them.',
        source_material: 'Sun Tzu — The Art of War',
        analysis:
          'Fragmented national air-defense batteries fail against saturation salvos because detection latency compounds across borders. Merging sensor telemetry into a unified command mesh transforms disparate sovereign armies into a single coordinated formation—echoing classical principles on centralized signaling across dispersed units.',
        image_url: makeTerminalSvg(
          'CASE // GEO-02F4',
          'SECTOR // EASTERN AIR GRID',
          '#ff4242',
          `<polygon points="400,195 565,480 235,480" fill="rgba(255,66,66,0.1)" stroke="#f2f2f4" stroke-width="1.4"/>
           <polygon points="400,265 505,448 295,448" fill="none" stroke="#ff4242" stroke-width="1.8"/>
           <line x1="230" y1="240" x2="400" y2="380" stroke="#ff4242" stroke-width="1.5" stroke-dasharray="5 4"/>
           <line x1="570" y1="240" x2="400" y2="380" stroke="#ff4242" stroke-width="1.5" stroke-dasharray="5 4"/>`
        ),
        graph: {
          nodes: [
            { id: 'European Ministries', label: 'State', country: 'European Union' },
            { id: 'Integrated Air Shield', label: 'Organization', country: 'Germany' },
            { id: 'Energy Substations', label: 'Location', country: 'Ukraine' },
            { id: 'Defense Consortia', label: 'Organization', country: 'France' },
            { id: 'Eastern Theater', label: 'Location', country: 'Ukraine' },
          ],
          edges: [
            { source: 'European Ministries', target: 'Energy Substations', relation: 'unifies radar shield' },
            { source: 'Defense Consortia', target: 'Integrated Air Shield', relation: 'doubles interceptors' },
            { source: 'Integrated Air Shield', target: 'Energy Substations', relation: 'shields' },
            { source: 'Energy Substations', target: 'Eastern Theater', relation: 'located in' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'European Ministries', text: 'European defense ministries convened in Brussels after nocturnal grid strikes.' },
          { type: 'subject_b', entity_id: 'Energy Substations', text: 'Across Ukraine, critical energy substations remain under saturation threat.' },
          { type: 'action', source: 'European Ministries', target: 'Energy Substations', edge_label: 'unifies radar shield', text: 'European Ministries unifies radar shield telemetry and doubles surface-to-air interceptor output.' },
          { type: 'context', text: 'Shared sensor meshes convert fragmented sovereign batteries into a single coordinated defense grid.' },
        ],
      },
      {
        id: 'demo-geo-islandchain',
        cluster_id: 'GEO-03C1',
        domain: 'geopolitics',
        date: todayStr,
        title: 'Indo-Pacific Treaty Partners Expand Dispersed-Basing Drills Across First Island Chain',
        historical_parallel: 'Archipelagic Distributed Defense & Agile Basing',
        summary:
          'Treaty partners initiated two-week dispersed-basing exercises testing rapid runway repair, mobile anti-ship batteries, and optical satellite relays across austere archipelagic outposts.',
        matched_quote:
          'When the army is united and its preparations are swift, the enemy will not know where to defend; when its posture is dispersed yet coordinated, the enemy will not know where to strike.',
        source_material: 'Wu Tzu — Wuzi',
        analysis:
          'Fixed mega-bases are vulnerable to precision first-strike salvos. Dispersing launch nodes across dozens of austere island airstrips converts geography into survivability—mirroring Wuzi’s doctrine of fluid, unpredictable force distribution.',
        image_url: null,
        graph: {
          nodes: [
            { id: 'Indo-Pacific Coalition', label: 'Organization', country: 'Japan' },
            { id: 'First Island Chain', label: 'Location', country: 'Taiwan' },
            { id: 'Allied Naval Command', label: 'Military', country: 'United States' },
            { id: 'Mobile Anti-Ship Units', label: 'Military', country: 'Japan' },
          ],
          edges: [
            { source: 'Indo-Pacific Coalition', target: 'First Island Chain', relation: 'conducts drills' },
            { source: 'Allied Naval Command', target: 'Indo-Pacific Coalition', relation: 'coordinates logistics' },
            { source: 'Mobile Anti-Ship Units', target: 'First Island Chain', relation: 'disperses across' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Indo-Pacific Coalition', text: 'Indo-Pacific treaty partners launched two-week agile basing operations from Japan.' },
          { type: 'subject_b', entity_id: 'First Island Chain', text: 'Forward units deployed across austere outposts spanning the First Island Chain.' },
          { type: 'action', source: 'Indo-Pacific Coalition', target: 'First Island Chain', edge_label: 'conducts drills', text: 'Indo-Pacific Coalition conducts drills in rapid runway repair and mobile anti-ship relays.' },
          { type: 'context', text: 'Dispersing launch nodes across archipelagic terrain denies precision first-strike targeting.' },
        ],
      },
      {
        id: 'demo-geo-backchannel',
        cluster_id: 'GEO-04E2',
        domain: 'geopolitics',
        date: todayStr,
        title: 'Backchannel Envoys Convene Over Corridor Access While Border Artillery Persists',
        historical_parallel: 'Coercive Bargaining Under Simultaneous Armed Pressure',
        summary:
          'Mediators in a neutral capital opened closed-door negotiations on humanitarian transit corridors and detainee exchanges even as opposing forces maintained artillery pressure along contested lines.',
        matched_quote:
          'Even though a state may be vast, if it loves warfare it will inevitably perish; even though the realm may be at peace, if it forgets warfare it will inevitably be imperiled.',
        source_material: 'The Methods of Sima — Sima Fa',
        analysis:
          'Negotiating while escalating kinetic pressure is a classic coercive-diplomacy pattern: each side calibrates battlefield friction to shape concessions at the table without appearing domestically weak.',
        image_url: null,
        graph: {
          nodes: [
            { id: 'Neutral Mediators', label: 'Leader', country: 'Switzerland' },
            { id: 'Regional Ministries', label: 'State', country: 'Turkey' },
            { id: 'Humanitarian Corridors', label: 'Event', country: 'Ukraine' },
            { id: 'Eastern Theater', label: 'Location', country: 'Ukraine' },
          ],
          edges: [
            { source: 'Neutral Mediators', target: 'Regional Ministries', relation: 'hosts talks' },
            { source: 'Neutral Mediators', target: 'Humanitarian Corridors', relation: 'proposes access' },
            { source: 'Humanitarian Corridors', target: 'Eastern Theater', relation: 'stabilizes' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Neutral Mediators', text: 'Neutral mediators opened closed-door backchannel negotiations in Switzerland.' },
          { type: 'subject_b', entity_id: 'Regional Ministries', text: 'Envoys from regional ministries arrived while border artillery persisted.' },
          { type: 'action', source: 'Neutral Mediators', target: 'Regional Ministries', edge_label: 'hosts talks', text: 'Neutral Mediators hosts talks on humanitarian transit corridors and detainee exchanges.' },
          { type: 'context', text: 'Coercive diplomacy pairs active battlefield friction with calibrated concessions at the table.' },
        ],
      },

      // ===================== FINANCE (BLUE / L) =====================
      {
        id: 'demo-fin-sovereign-yields',
        cluster_id: 'FIN-01B2',
        domain: 'finance',
        date: todayStr,
        title: 'Long-Dated Sovereign Bond Yields Spike as Central Banks Signal Prolonged Tightening',
        historical_parallel: '1979–1981 Volcker Credibility Shock & Fiscal-Monetary Friction',
        summary:
          'Benchmark 10-year and 30-year sovereign bond yields climbed sharply after major central banks signaled reluctance to ease policy amid sticky services inflation and record sovereign issuance calendars. Term premia widened across G7 debt curves while currency desks repriced carry-trade exposures.',
        matched_quote:
          'There is no subtler, no surer means of overturning the existing basis of society than to debauch the currency. The process engages all the hidden forces of economic law on the side of destruction.',
        source_material: 'John Maynard Keynes — The Economic Consequences of the Peace',
        analysis:
          'When expanding fiscal deficits collide with inflation-wary central banks, bond markets enforce discipline through rising term premia. Much like the late-1970s credibility struggle, monetary authorities face an asymmetric trap: easing prematurely unanchors inflation expectations, while holding firm stresses leveraged sovereign and corporate borrowers.',
        image_url: makeTerminalSvg(
          'CASE // FIN-01B2',
          'SECTOR // SOVEREIGN DEBT CURVE',
          '#4da6ff',
          `<polyline points="120,520 230,480 320,495 430,360 540,310 670,210" fill="none" stroke="#4da6ff" stroke-width="2.2"/>
           <polyline points="120,550 250,515 360,525 460,440 570,415 670,355" fill="none" stroke="rgba(242,242,244,0.45)" stroke-width="1.3" stroke-dasharray="4 4"/>
           <circle cx="430" cy="360" r="8" fill="#4da6ff"/>
           <circle cx="670" cy="210" r="10" fill="none" stroke="#f2f2f4" stroke-width="1.6"/>`
        ),
        graph: {
          nodes: [
            { id: 'Central Banks', label: 'Organization', country: 'United States' },
            { id: 'Sovereign Bond Yields', label: 'Market', country: 'United Kingdom' },
            { id: 'G7 Treasuries', label: 'Market', country: 'Japan' },
            { id: 'FX Carry Trades', label: 'Market', country: 'Japan' },
            { id: 'Fiscal Deficits', label: 'Event', country: 'United States' },
          ],
          edges: [
            { source: 'Central Banks', target: 'Sovereign Bond Yields', relation: 'pushes yields higher' },
            { source: 'Fiscal Deficits', target: 'G7 Treasuries', relation: 'expands supply' },
            { source: 'Sovereign Bond Yields', target: 'FX Carry Trades', relation: 'triggers unwind' },
            { source: 'G7 Treasuries', target: 'Sovereign Bond Yields', relation: 'widens term premia' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Central Banks', text: 'Major central banks signaled reluctance to ease policy amid sticky services inflation.' },
          { type: 'subject_b', entity_id: 'Sovereign Bond Yields', text: 'Across London and G7 desks, long-dated sovereign bond yields repriced sharply.' },
          { type: 'action', source: 'Central Banks', target: 'Sovereign Bond Yields', edge_label: 'pushes yields higher', text: 'Central Banks pushes yields higher, widening term premia across sovereign debt curves.' },
          { type: 'context', text: 'Carry-trade desks unwound leverage as fiscal deficits collided with prolonged monetary restraint.' },
        ],
      },
      {
        id: 'demo-fin-minerals-tariffs',
        cluster_id: 'FIN-02D8',
        domain: 'finance',
        date: todayStr,
        title: 'Export Licensing & Tariff Walls Tighten Around Critical Minerals and Lithography Supply',
        historical_parallel: '1930s Mercantilist Bloc Fragmentation & Strategic Resource Stockpiling',
        summary:
          'Trade ministries unveiled fresh export licensing on refined rare-earth alloys and semiconductor precursors alongside retaliatory tariff schedules. Industrial buyers accelerated off-exchange physical stockpiling while sovereign wealth funds backed domestic refining joint ventures.',
        matched_quote:
          'The state that lacks granaries and arsenals cannot sustain a protracted campaign, however valiant its generals may be.',
        source_material: 'Wei Liao Tzu',
        analysis:
          'Global capital is repricing efficiency downward in favor of supply-chain sovereignty. Just as 1930s trade blocs replaced open multilateral commerce with imperial preference zones, today’s export controls turn upstream minerals and fabrication tooling into financialized instruments of statecraft.',
        image_url: makeTerminalSvg(
          'CASE // FIN-02D8',
          'SECTOR // CRITICAL SUPPLY CHAINS',
          '#4da6ff',
          `<rect x="260" y="240" width="280" height="280" fill="rgba(77,166,255,0.08)" stroke="#f2f2f4" stroke-width="1.4"/>
           <rect x="315" y="295" width="170" height="170" fill="none" stroke="#4da6ff" stroke-width="1.8"/>
           <line x1="260" y1="240" x2="540" y2="520" stroke="rgba(77,166,255,0.45)" stroke-width="1.2"/>
           <line x1="540" y1="240" x2="260" y2="520" stroke="rgba(77,166,255,0.45)" stroke-width="1.2"/>`
        ),
        graph: {
          nodes: [
            { id: 'Trade Ministries', label: 'State', country: 'China' },
            { id: 'Rare-Earth Minerals', label: 'Market', country: 'China' },
            { id: 'Semiconductor Supply', label: 'Market', country: 'Taiwan' },
            { id: 'Sovereign Funds', label: 'Organization', country: 'United States' },
            { id: 'Tariff Escalation', label: 'Event', country: 'United States' },
          ],
          edges: [
            { source: 'Trade Ministries', target: 'Semiconductor Supply', relation: 'restricts mineral exports' },
            { source: 'Tariff Escalation', target: 'Semiconductor Supply', relation: 'raises input costs' },
            { source: 'Sovereign Funds', target: 'Rare-Earth Minerals', relation: 'finances stockpiles' },
            { source: 'Trade Ministries', target: 'Tariff Escalation', relation: 'enacts' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Trade Ministries', text: 'Trade ministries unveiled fresh export licensing on refined rare-earth alloys.' },
          { type: 'subject_b', entity_id: 'Semiconductor Supply', text: 'Downstream fabrication hubs across Taiwan face tighter semiconductor precursor flows.' },
          { type: 'action', source: 'Trade Ministries', target: 'Semiconductor Supply', edge_label: 'restricts mineral exports', text: 'Trade Ministries restricts mineral exports alongside retaliatory tariff schedules.' },
          { type: 'context', text: 'Industrial buyers accelerated physical stockpiling as capital reprices supply-chain sovereignty.' },
        ],
      },
      {
        id: 'demo-fin-gold-reserves',
        cluster_id: 'FIN-03F1',
        domain: 'finance',
        date: todayStr,
        title: 'Emerging-Market Reserve Managers Accelerate Gold Accumulation & Local-Currency Swaps',
        historical_parallel: 'Late Bretton Woods Reserve Diversification (1965–1971)',
        summary:
          'Quarterly IMF reserve disclosures showed emerging-market central banks extending multi-year bullion purchases while expanding bilateral local-currency settlement lines to insulate trade balances from sanctions and dollar funding volatility.',
        matched_quote:
          'Money is a matter of belief, and belief shifts quietly long before the official parity breaks.',
        source_material: 'Charles P. Kindleberger — Manias, Panics, and Crashes',
        analysis:
          'Quiet balance-sheet diversification mirrors the pre-1971 European central bank shift from dollar holdings into physical gold. Reserve shifts rarely unfold overnight; they accumulate incrementally until liquidity stress reveals a structurally multipolar settlement architecture.',
        image_url: null,
        graph: {
          nodes: [
            { id: 'Central Banks', label: 'Organization', country: 'China' },
            { id: 'Gold Bullion', label: 'Market', country: 'Switzerland' },
            { id: 'FX Swap Lines', label: 'Market', country: 'India' },
            { id: 'IMF Disclosures', label: 'Event', country: 'United States' },
          ],
          edges: [
            { source: 'Central Banks', target: 'Gold Bullion', relation: 'accumulates reserves' },
            { source: 'Central Banks', target: 'FX Swap Lines', relation: 'expands settlement' },
            { source: 'IMF Disclosures', target: 'Gold Bullion', relation: 'confirms inflows' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Central Banks', text: 'Emerging-market central banks extended multi-year reserve diversification.' },
          { type: 'subject_b', entity_id: 'Gold Bullion', text: 'Physical bullion clearing desks in Switzerland recorded steady sovereign inflows.' },
          { type: 'action', source: 'Central Banks', target: 'Gold Bullion', edge_label: 'accumulates reserves', text: 'Central Banks accumulates reserves while expanding bilateral local-currency swap lines.' },
          { type: 'context', text: 'Quiet balance-sheet diversification echoes late Bretton Woods shifts toward multipolar settlement.' },
        ],
      },
      {
        id: 'demo-fin-private-credit',
        cluster_id: 'FIN-04A5',
        domain: 'finance',
        date: todayStr,
        title: 'Shadow-Banking Liquidity Scrutinized as Private Credit Refinancing Wall Approaches',
        historical_parallel: '2007 Off-Balance-Sheet Maturity Mismatch & Shadow Credit Cycles',
        summary:
          'Financial stability regulators flagged rising payment-in-kind (PIK) amendments across direct-lending funds as mid-market borrowers confront higher-for-longer refinancing costs outside traditional bank balance sheets.',
        matched_quote:
          'Stability itself is destabilizing: prolonged tranquility encourages ever-greater leverage until cash flows can no longer service interest.',
        source_material: 'Hyman Minsky — Stabilizing an Unstable Economy',
        analysis:
          'When credit migrates from regulated banks into opaque non-bank vehicles, surface volatility drops while systemic fragility builds beneath. Rising PIK usage echoes Minsky’s transition from speculative toward Ponzi financing right before refinancing windows tighten.',
        image_url: null,
        graph: {
          nodes: [
            { id: 'Private Credit Funds', label: 'Organization', country: 'United States' },
            { id: 'Stability Regulators', label: 'Organization', country: 'Switzerland' },
            { id: 'Sovereign Bond Yields', label: 'Market', country: 'United Kingdom' },
            { id: 'Refinancing Wall', label: 'Event', country: 'United States' },
          ],
          edges: [
            { source: 'Stability Regulators', target: 'Private Credit Funds', relation: 'scrutinizes liquidity' },
            { source: 'Sovereign Bond Yields', target: 'Refinancing Wall', relation: 'raises debt cost' },
            { source: 'Private Credit Funds', target: 'Refinancing Wall', relation: 'extends PIK loans' },
          ],
        },
        narration_beats: [
          { type: 'subject_a', entity_id: 'Stability Regulators', text: 'Financial stability regulators in Basel flagged rising payment-in-kind amendments.' },
          { type: 'subject_b', entity_id: 'Private Credit Funds', text: 'Direct-lending private credit funds face a steep mid-market refinancing wall.' },
          { type: 'action', source: 'Stability Regulators', target: 'Private Credit Funds', edge_label: 'scrutinizes liquidity', text: 'Stability Regulators scrutinizes liquidity across opaque non-bank lending vehicles.' },
          { type: 'context', text: 'Higher-for-longer rates test shadow-banking resilience outside traditional bank balance sheets.' },
        ],
      },
    ],
    [yesterdayStr]: [
      {
        id: 'demo-geo-yest-orbital',
        cluster_id: 'GEO-00B8',
        domain: 'geopolitics',
        date: yesterdayStr,
        title: 'Defense Space Agencies Test Optical Satellite Failover After Northern GNSS Jamming',
        historical_parallel: 'Wartime Signal Interception & Redundant Telegraph Lines',
        summary:
          'Allied space commands completed failover drills routing encrypted navigation telemetry via commercial optical cross-links after persistent electronic spoofing degraded northern maritime corridors.',
        matched_quote:
          'Those who govern must guard the eyes and ears of the city as jealously as its walls, lest rumor and blindness undo the guardians before the gate is touched.',
        source_material: 'Plato — The Republic',
        analysis:
          'Electronic warfare targets situational awareness before kinetic contact. Redundant orbital relays preserve sovereign command continuity when terrestrial positioning signals are contested.',
        image_url: null,
        graph: {
          nodes: [
            { id: 'Defense Space Agencies', label: 'Military' },
            { id: 'Optical Satellite Mesh', label: 'Organization' },
            { id: 'Northern Corridors', label: 'Location' },
            { id: 'GNSS Spoofing', label: 'Event' },
          ],
          edges: [
            { source: 'GNSS Spoofing', target: 'Northern Corridors', relation: 'degrades navigation' },
            { source: 'Defense Space Agencies', target: 'Optical Satellite Mesh', relation: 'activates failover' },
            { source: 'Optical Satellite Mesh', target: 'Northern Corridors', relation: 'restores telemetry' },
          ],
        },
      },
      {
        id: 'demo-fin-yest-opec',
        cluster_id: 'FIN-00C4',
        domain: 'finance',
        date: yesterdayStr,
        title: 'Energy Freight & Crude Forward Curves Reprice Amid Transit Chokepoint Insurance Surge',
        historical_parallel: '1973 Maritime Energy Chokepoint Risk Premium',
        summary:
          'Tanker war-risk insurance premiums and Brent backwardation widened sharply as maritime underwriters reassessed transit exposure across strategic sea lanes.',
        matched_quote:
          'Every great shift in trade routes quietly redraws the map of wealth and political leverage.',
        source_material: 'Fernand Braudel — Civilization and Capitalism',
        analysis:
          'Energy markets translate geopolitical risk instantly into freight spreads and forward curves—demonstrating how maritime choke points link security shocks directly into global inflation expectations.',
        image_url: null,
        graph: {
          nodes: [
            { id: 'Crude Futures', label: 'Market' },
            { id: 'Maritime Underwriters', label: 'Organization' },
            { id: 'Strait Chokepoint', label: 'Location' },
          ],
          edges: [
            { source: 'Strait Chokepoint', target: 'Maritime Underwriters', relation: 'spikes war-risk fees' },
            { source: 'Maritime Underwriters', target: 'Crude Futures', relation: 'widens backwardation' },
          ],
        },
      },
    ],
  };
}
