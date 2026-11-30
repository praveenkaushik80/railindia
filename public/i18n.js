// English and Hindi for the whole site.
//
// Markup carries the keys: data-i18n sets text, data-i18n-html sets inner HTML (for strings with
// links), data-i18n-placeholder and data-i18n-aria-label set those attributes. Scripts use t().
// The choice is kept in localStorage and can be forced with ?lang=hi.

export const LANGS = { en: 'English', hi: 'हिंदी' };

const STRINGS = {
  en: {
    'lang.label': 'Language',
    'nav.home': 'RailIndia home',
    'nav.map': 'Map',
    'nav.assistant': 'Assistant',

    'map.title': 'RailIndia — how far can you go by train?',
    'map.from': 'From',
    'map.from.placeholder': 'Starting station, e.g. NDLS',
    'map.to': 'To',
    'map.to.optional': 'optional',
    'map.to.placeholder': 'Destination, e.g. MMCT',
    'map.date': 'Travel date',
    'map.hours': 'Maximum travel time',
    'map.hours.value': '{h} h',
    'map.hours.chip': '≤ {h} h',
    'map.hint': 'Click the map to start from the nearest station; right-click to make it the destination.',
    'map.calculating': 'Calculating…',
    'map.times.failed': 'Could not load travel times.',
    'map.stat': '{count} stations within {hours} h of {station}.',
    'map.stat.none': 'No stations within {hours} h of {station}.',
    'map.message.destCleared': 'Destination cleared: it was the same as the new starting station.',
    'map.message.sameStation': 'The destination can’t be the same as the starting station.',
    'map.legend.scale': 'Travel time',
    'map.tooltip.start': 'starting station',
    'map.tooltip.destination': 'destination',
    'map.tooltip.pick': 'click to start here',
    'map.tooltip.unreachable': 'not reachable within 48 h',
    'map.options.noMatch': 'No station matches that name or code.',

    'journey.searching': 'Finding the fastest journey…',
    'journey.failed': 'Could not find a journey.',
    'journey.direct': '{time} · direct',
    'journey.changes_one': '{time} · {count} change',
    'journey.changes_other': '{time} · {count} changes',
    'journey.change': 'Change at {station} · wait {time}',
    'journey.runsDaily': 'Runs daily from {code}',
    'journey.runsOn': 'Runs on {days} from {code}',
    'journey.nextDay': 'Leaves on {date}, the next day with a journey.',
    'direct.heading': 'Direct trains on {date} ({count})',
    'direct.none': 'No direct trains on this date.',
    'direct.more': 'More direct trains on other days ({count})',
    'direct.daily': 'daily',
    'book.irctc': 'Book on IRCTC ↗',
    'book.copy': 'Copy details',
    'book.copied': 'Copied',
    'book.unreserved': 'Unreserved local train: buy a ticket at the station or in the RailOne app.',
    'book.note': 'IRCTC opens on its search page: enter the stations and date from “Copy details”, then pick the train.',
    'book.noteSeparate': ' Each train is a separate booking.',
    'book.noteApp': ' On a phone you can also book in Indian Railways’ RailOne app (reserved and unreserved).',

    'chat.open': 'Ask RailIndia',
    'chat.title': 'Ask RailIndia',
    'chat.subtitle': '· built-in AI',
    'chat.clear': 'Clear chat',
    'chat.close': 'Close chat',
    'chat.placeholder': 'Ask about trains, routes, travel times…',
    'chat.send': 'Send',
    'chat.stop': 'Stop',
    'chat.thinking': 'Thinking…',
    'chat.failed': 'The assistant could not answer. Please try again.',
    'chat.stopped': 'Stopped. This question won’t be remembered.',
    'chat.error': 'Something went wrong:',
    'chat.suggestion1': 'Fastest way from Delhi to Goa?',
    'chat.suggestion2': 'Which trains run direct from Howrah to Puri?',
    'chat.suggestion3': 'Where can I get from Bengaluru within 6 hours?',

    'notes.method': 'Map: fastest scheduled ride per leg, plus 30 min per change of train; waiting for a connection is not counted. Destination: the shortest real journey leaving on your travel date, using only trains that run that day and waiting for each with at least 30 min to change.',
    'notes.source': 'Timetable: community GTFS by <a href="https://github.com/Neo2308/indianrailways-gtfs" target="_blank" rel="noopener">Neo2308</a> via <a href="https://github.com/reclaimchennai/India_GTFS" target="_blank" rel="noopener">India_GTFS</a><span id="feedDate"></span>. Not official Indian Railways data.',

    // ---- Landing page ----
    'home.title': 'RailIndia — how far can you go by train?',
    'home.description': 'Pick any Indian station and see everywhere you can reach by train, coloured by travel time. Plan the fastest journey for a date, list direct trains, or just ask the built-in assistant.',
    'home.nav.map': 'The map',
    'home.nav.planner': 'Journeys',
    'home.nav.assistant': 'Assistant',
    'home.nav.faq': 'FAQ',
    'home.nav.open': 'Open the map',
    'home.hero.eyebrow': 'Indian Railways, by travel time',
    'home.hero.h1': 'How far can you get <em>by train today?</em>',
    'home.hero.lede': 'Pick any of India\u2019s 8,500+ stations and the whole network recolours around it: every place you can reach, shaded by how long the trains take. Then set a destination and a date to get the fastest real journey, change by change.',
    'home.hero.cta1': 'Explore from New Delhi',
    'home.hero.cta2': 'Howrah → Puri',
    'home.hero.hint': 'No sign-up. Nothing to install.',
    'home.hero.caption': 'Everywhere within 12 hours of Howrah Jn — 2,361 stations.',
    'home.hero.imgAlt': 'The RailIndia map: the area around Howrah washed in deep red fading to pale yellow by travel time, with the controls in a bar across the top.',
    'home.stats.label': 'What is in the timetable',
    'home.stats.stations': 'stations on the map',
    'home.stats.trains': 'trains in the timetable',
    'home.stats.reach': 'how far the search reaches',
    'home.stats.change': 'allowed for every change',
    'home.stats.reach.value': '48h',
    'home.stats.change.value': '30 min',
    'home.map.tag': 'The map',
    'home.map.h2': 'A travel-time atlas of the network',
    'home.map.p': 'The whole country is washed in travel time. Choose a starting point and the map repaints around it — deep red for the first hour or two, orange through the afternoon, pale yellow at the far end of a 36-hour ride. The chips and the slider trim it to the time you actually have.',
    'home.map.li1': 'Left-click a dot to start there, right-click to make it the destination.',
    'home.map.li2': 'Search by station name or code, with the usual codes first: NDLS, HWH, MAS, MMCT.',
    'home.map.li3': 'Share what you are looking at — the address carries the stations and the date.',
    'home.map.cta': 'Start from Chennai Central',
    'home.map.imgAlt': 'Stations coloured by travel time radiating from Howrah Junction across eastern India.',
    'home.planner.tag': 'Journey planner',
    'home.planner.h2': 'The fastest way there, on the day you travel',
    'home.planner.p': 'Add a destination and a date and RailIndia follows the clock and the calendar: only trains that actually run that day, waiting for each connection, and at least half an hour to change platforms. You get the total time, every leg, and the route drawn across the map.',
    'home.planner.li1': 'Each leg lists train number, name, times and the days it runs.',
    'home.planner.li2': 'Below it, every direct train for that pair — today\u2019s first, the rest folded away.',
    'home.planner.li3': 'A booking link to IRCTC with the details ready to copy, and a note when the train is an unreserved local.',
    'home.planner.cta': 'See New Delhi → Mumbai Central',
    'home.planner.caption': 'New Delhi → Mumbai Central: 15h 40m, direct, with the route traced stop by stop.',
    'home.planner.imgAlt': 'A planned journey from New Delhi to Mumbai Central: 15h 40m direct on the 12952 Tejas Rajdhani, drawn as a blue line down the map.',
    'home.assistant.tag': 'Ask RailIndia',
    'home.assistant.h2': 'An assistant that reads the timetable, not the internet',
    'home.assistant.p': 'Ask in plain English. The assistant looks things up in the same timetable the map uses — resolving station names, listing direct trains, planning journeys — and shows each lookup as it happens. Answers about a route also move the map underneath.',
    'home.assistant.ask1': 'Fastest way from Delhi to Goa?',
    'home.assistant.ask2': 'Direct trains Howrah → Puri?',
    'home.assistant.ask3': 'Where can I reach from Bengaluru in 6h?',
    'home.assistant.li1': 'No API key and no account: the assistant runs on the site\u2019s own AI.',
    'home.assistant.li2': 'It never invents a train — if the feed doesn\u2019t have it, it says so.',
    'home.assistant.cta': 'Ask a question',
    'home.assistant.caption': 'Every answer is built from tool lookups you can watch tick by.',
    'home.assistant.imgAlt': 'The Ask RailIndia panel answering which trains run direct from Howrah to Puri, listing four trains with times and running days.',
    'home.notes.source.h3': 'Where the timetable comes from',
    'home.notes.source.p': 'The community Indian Railways GTFS feed by <a href="https://github.com/Neo2308/indianrailways-gtfs" target="_blank" rel="noopener">Neo2308</a>, packaged by <a href="https://github.com/reclaimchennai/India_GTFS" target="_blank" rel="noopener">India_GTFS</a>. It is not official Indian Railways data<span id="feedDate"></span>.',
    'home.notes.colours.h3': 'How the colours are worked out',
    'home.notes.colours.p': 'Each leg is the fastest scheduled ride between two stops of one train, plus 30 minutes for every change. Waiting for a connection isn\u2019t counted, so the map is an optimistic typical-day estimate rather than a promise.',
    'home.notes.before.h3': 'Before you travel',
    'home.notes.before.p': 'Confirm timings, fares, seat availability and live running on IRCTC or NTES. Reserved tickets are sold on IRCTC; unreserved local trains are bought at the station or in the RailOne app.',
    'home.faq.tag': 'FAQ',
    'home.faq.h2': 'Questions people ask',
    'home.faq.intro': 'What the map can tell you, what it can\u2019t, and where the numbers come from.',
    'home.faq.q1': 'Are these times accurate enough to plan a trip?',
    'home.faq.a1': 'The coloured map is an estimate. It takes the fastest scheduled ride between stops and adds 30 minutes for each change, but it does not wait for real connections or check which days a train runs — so a far-away dot may be optimistic. The journey planner is the strict one: give it a destination and a date and it uses only trains running on those days, waits for each departure and keeps a 30-minute minimum change. Always confirm on IRCTC or NTES before you book.',
    'home.faq.q2': 'How current is the timetable?',
    'home.faq.a2': 'It comes from a community GTFS feed of Indian Railways<span id="faqFeed"></span>, rebuilt into a compact network file that the server keeps in memory. Special trains whose calendar has already ended are dropped. The feed is not official and does miss some services — Vande Bharat 22439 New Delhi–Katra, for example — so treat a missing train as a gap in the data, not proof that it doesn\u2019t run.',
    'home.faq.q3': 'What do the colours mean?',
    'home.faq.a3': 'The colour is a travel time from your chosen station: deep red within the first hour or two, orange through two to eight hours, pale yellow out to 36 hours and beyond. The chips and the slider cut the map down to the time you actually have, so you can see exactly where a long weekend or an overnight train can take you.',
    'home.faq.q4': 'Can I book tickets here?',
    'home.faq.a4': 'No. RailIndia only reads a timetable; it has no fares, no seat availability and no payments. Every train in the planner links to IRCTC\u2019s search page with a "Copy details" button for the train number, station codes and date, because IRCTC can\u2019t be pre-filled from a link. EMU, MEMU and DEMU locals aren\u2019t reserved at all — buy those at the station or in the RailOne app.',
    'home.faq.q5': 'Do I need an API key for the assistant?',
    'home.faq.a5': 'No. The assistant runs on the site\u2019s own AI, server-side, so there is nothing to sign up for. It answers only from the timetable through four lookups — find stations, direct trains, fastest journey, reachable within — and you can watch each one run. If the feed has no answer, it says so rather than inventing a train.',
    'home.faq.q6': 'Is anything stored about me?',
    'home.faq.a6': 'There are no accounts and no tracking of your searches. The chat history lives in your browser tab only and disappears when you close it; the server keeps nothing between requests. Links you share carry just the station codes and date in the address.',
    'home.faq.q7': 'Does it work on a phone?',
    'home.faq.a7': 'Yes. The map, the planner and the assistant all work in a mobile browser. Tap a station to start from it and long-press one to set it as the destination; the panels stack above the map so you can scroll through the legs of a journey one-handed.',
    'home.closing.h2': 'Pick a station. See the country shrink.',
    'home.closing.p': 'The whole network, recoloured in a second.',
    'home.closing.cta': 'Open the map',
    'home.footer.about': 'A travel-time map of the Indian Railways network, built from an open timetable feed. Free to use, no account, nothing stored about you.',
    'home.footer.explore': 'Explore',
    'home.footer.explore.map': 'The map',
    'home.footer.explore.planner': 'Journey planner',
    'home.footer.explore.assistant': 'Ask RailIndia',
    'home.footer.explore.faq': 'FAQ',
    'home.footer.data': 'Data',
    'home.footer.data.gtfs': 'GTFS feed source',
    'home.footer.data.package': 'India_GTFS package',
    'home.footer.data.ntes': 'Live running (NTES)',
    'home.footer.data.irctc': 'Book on IRCTC',
    'home.footer.contact': 'Contact',
    'home.footer.contact.bug': 'Report a problem',
    'home.footer.contact.correction': 'Timetable correction',
    'home.footer.contact.status': 'Service status',
    'home.footer.copyright': '© <span id="year">2026</span> RailIndia',
    'home.footer.dataCredit': 'Timetable data © its contributors',
    'home.footer.mapCredit': 'Basemap © Esri · Map rendering by Leaflet',
    'home.footer.disclaimer': 'Not affiliated with Indian Railways or IRCTC.',
    'home.feedDate': ', feed of {date}',
    'home.faqFeed': ' (the build on this site is the {date} feed)',
  },

  hi: {
    'lang.label': 'भाषा',
    'nav.home': 'रेलइंडिया होम',
    'nav.map': 'नक्शा',
    'nav.assistant': 'सहायक',

    'map.title': 'रेलइंडिया — ट्रेन से कितनी दूर जा सकते हैं?',
    'map.from': 'कहाँ से',
    'map.from.placeholder': 'प्रारंभिक स्टेशन, जैसे NDLS',
    'map.to': 'कहाँ तक',
    'map.to.optional': 'वैकल्पिक',
    'map.to.placeholder': 'गंतव्य, जैसे MMCT',
    'map.date': 'यात्रा की तारीख',
    'map.hours': 'अधिकतम यात्रा समय',
    'map.hours.value': '{h} घंटे',
    'map.hours.chip': '≤ {h} घं',
    'map.hint': 'नक्शे पर क्लिक करें तो पास का स्टेशन शुरुआत बनेगा; राइट-क्लिक करने पर वह गंतव्य बन जाएगा।',
    'map.calculating': 'गणना हो रही है…',
    'map.times.failed': 'यात्रा समय लोड नहीं हो सका।',
    'map.stat': '{station} से {hours} घंटे के भीतर {count} स्टेशन।',
    'map.stat.none': '{station} से {hours} घंटे के भीतर कोई स्टेशन नहीं।',
    'map.message.destCleared': 'गंतव्य हटा दिया गया: वह नए प्रारंभिक स्टेशन जैसा ही था।',
    'map.message.sameStation': 'गंतव्य और प्रारंभिक स्टेशन एक नहीं हो सकते।',
    'map.legend.scale': 'यात्रा समय',
    'map.tooltip.start': 'प्रारंभिक स्टेशन',
    'map.tooltip.destination': 'गंतव्य',
    'map.tooltip.pick': 'यहाँ से शुरू करने के लिए क्लिक करें',
    'map.tooltip.unreachable': '48 घंटे में नहीं पहुँचा जा सकता',
    'map.options.noMatch': 'इस नाम या कोड का कोई स्टेशन नहीं मिला।',

    'journey.searching': 'सबसे तेज़ यात्रा खोजी जा रही है…',
    'journey.failed': 'कोई यात्रा नहीं मिली।',
    'journey.direct': '{time} · सीधी',
    'journey.changes_one': '{time} · {count} बदलाव',
    'journey.changes_other': '{time} · {count} बदलाव',
    'journey.change': '{station} पर बदलें · प्रतीक्षा {time}',
    'journey.runsDaily': '{code} से रोज़ चलती है',
    'journey.runsOn': '{code} से {days} को चलती है',
    'journey.nextDay': '{date} को चलती है, अगली उपलब्ध यात्रा।',
    'direct.heading': '{date} को सीधी ट्रेनें ({count})',
    'direct.none': 'इस तारीख को कोई सीधी ट्रेन नहीं।',
    'direct.more': 'अन्य दिनों की सीधी ट्रेनें ({count})',
    'direct.daily': 'रोज़',
    'book.irctc': 'IRCTC पर बुक करें ↗',
    'book.copy': 'विवरण कॉपी करें',
    'book.copied': 'कॉपी हो गया',
    'book.unreserved': 'अनारक्षित लोकल ट्रेन: टिकट स्टेशन पर या RailOne ऐप में लें।',
    'book.note': 'IRCTC अपने सर्च पेज पर खुलता है: “विवरण कॉपी करें” से स्टेशन और तारीख भरें, फिर ट्रेन चुनें।',
    'book.noteSeparate': ' हर ट्रेन की बुकिंग अलग होगी।',
    'book.noteApp': ' फ़ोन पर भारतीय रेल के RailOne ऐप से भी बुक कर सकते हैं (आरक्षित और अनारक्षित दोनों)।',

    'chat.open': 'रेलइंडिया से पूछें',
    'chat.title': 'रेलइंडिया से पूछें',
    'chat.subtitle': '· अंतर्निहित AI',
    'chat.clear': 'चैट साफ़ करें',
    'chat.close': 'चैट बंद करें',
    'chat.placeholder': 'ट्रेन, रूट या यात्रा समय के बारे में पूछें…',
    'chat.send': 'भेजें',
    'chat.stop': 'रोकें',
    'chat.thinking': 'सोच रहा है…',
    'chat.failed': 'सहायक उत्तर नहीं दे सका। कृपया फिर कोशिश करें।',
    'chat.stopped': 'रोक दिया गया। यह सवाल याद नहीं रखा जाएगा।',
    'chat.error': 'कुछ गड़बड़ हो गई:',
    'chat.suggestion1': 'दिल्ली से गोवा सबसे तेज़ कैसे पहुँचें?',
    'chat.suggestion2': 'हावड़ा से पुरी कौन सी सीधी ट्रेनें हैं?',
    'chat.suggestion3': 'बेंगलुरु से 6 घंटे में कहाँ पहुँच सकते हैं?',

    'notes.method': 'नक्शा: हर चरण में एक ट्रेन की सबसे तेज़ निर्धारित यात्रा, और ट्रेन बदलने पर 30 मिनट जोड़े जाते हैं; कनेक्शन की प्रतीक्षा नहीं गिनी जाती। गंतव्य: आपकी यात्रा तारीख को चलने वाली ट्रेनों से सबसे छोटी वास्तविक यात्रा, हर बदलाव के लिए कम से कम 30 मिनट के साथ।',
    'notes.source': 'समय-सारणी: <a href="https://github.com/Neo2308/indianrailways-gtfs" target="_blank" rel="noopener">Neo2308</a> का सामुदायिक GTFS, <a href="https://github.com/reclaimchennai/India_GTFS" target="_blank" rel="noopener">India_GTFS</a> के ज़रिए<span id="feedDate"></span>. यह भारतीय रेल का आधिकारिक डेटा नहीं है।',

    // ---- Landing page ----
    'home.title': 'रेलइंडिया — ट्रेन से कितनी दूर जा सकते हैं?',
    'home.description': 'भारत का कोई भी स्टेशन चुनिए और देखिए कि ट्रेन से कहाँ-कहाँ पहुँचा जा सकता है, यात्रा समय के हिसाब से रंगों में। किसी तारीख के लिए सबसे तेज़ यात्रा बनाइए, सीधी ट्रेनों की सूची देखिए, या बस अंतर्निहित सहायक से पूछिए।',
    'home.nav.map': 'नक्शा',
    'home.nav.planner': 'यात्राएँ',
    'home.nav.assistant': 'सहायक',
    'home.nav.faq': 'सामान्य प्रश्न',
    'home.nav.open': 'नक्शा खोलें',
    'home.hero.eyebrow': 'भारतीय रेल, यात्रा समय के नज़रिए से',
    'home.hero.h1': 'आज ट्रेन से <em>कितनी दूर जा सकते हैं?</em>',
    'home.hero.lede': 'भारत के 8,500+ स्टेशनों में से कोई भी चुनिए और पूरा रेल नेटवर्क उसी के हिसाब से नए रंगों में ढल जाता है: हर वह जगह जहाँ आप पहुँच सकते हैं, इस आधार पर रंगी हुई कि ट्रेन कितना समय लेती है। फिर गंतव्य और तारीख डालिए और पाइए सबसे तेज़ असली यात्रा, हर बदलाव के साथ।',
    'home.hero.cta1': 'नई दिल्ली से शुरू करें',
    'home.hero.cta2': 'हावड़ा → पुरी',
    'home.hero.hint': 'कोई साइन-अप नहीं। कुछ इंस्टॉल करने की ज़रूरत नहीं।',
    'home.hero.caption': 'हावड़ा जं. से 12 घंटे के भीतर की हर जगह — 2,361 स्टेशन।',
    'home.hero.imgAlt': 'रेलइंडिया का नक्शा: हावड़ा के आसपास का इलाक़ा यात्रा समय के अनुसार गहरे लाल से हल्के पीले रंग में रंगा हुआ, नियंत्रण ऊपर की पट्टी में।',
    'home.stats.label': 'समय-सारणी में क्या है',
    'home.stats.stations': 'स्टेशन नक्शे पर',
    'home.stats.trains': 'ट्रेनें समय-सारणी में',
    'home.stats.reach': 'खोज यहाँ तक जाती है',
    'home.stats.change': 'हर ट्रेन बदलने के लिए',
    'home.stats.reach.value': '48 घं',
    'home.stats.change.value': '30 मिनट',
    'home.map.tag': 'नक्शा',
    'home.map.h2': 'पूरे नेटवर्क का यात्रा-समय एटलस',
    'home.map.p': 'पूरा देश यात्रा समय के रंगों में रंग जाता है। शुरुआत चुनिए और नक्शा उसी के इर्द-गिर्द फिर से रंग जाता है — पहले एक-दो घंटे के लिए गहरा लाल, दोपहर भर नारंगी, और 36 घंटे की लंबी यात्रा के छोर पर हल्का पीला। ऊपर के चिप्स और स्लाइडर उसे उतने ही समय तक सीमित कर देते हैं जितना आपके पास है।',
    'home.map.li1': 'किसी बिंदु पर लेफ़्ट-क्लिक करें तो वहाँ से यात्रा शुरू होगी, राइट-क्लिक करें तो वह गंतव्य बन जाएगा।',
    'home.map.li2': 'स्टेशन का नाम या कोड से खोजिए — जाने-पहचाने कोड सबसे ऊपर: NDLS, HWH, MAS, MMCT।',
    'home.map.li3': 'जो देख रहे हैं वह साझा कीजिए — पते (URL) में स्टेशन और तारीख दोनों शामिल रहते हैं।',
    'home.map.cta': 'चेन्नई सेंट्रल से शुरू करें',
    'home.map.imgAlt': 'पूर्वी भारत में हावड़ा जंक्शन से फैलते हुए, यात्रा समय के अनुसार रंगे स्टेशन।',
    'home.planner.tag': 'यात्रा प्लानर',
    'home.planner.h2': 'जिस दिन सफ़र करना है, उस दिन का सबसे तेज़ रास्ता',
    'home.planner.p': 'गंतव्य और तारीख जोड़िए और रेलइंडिया घड़ी और कैलेंडर दोनों का ध्यान रखता है: सिर्फ़ वही ट्रेनें जो उस दिन सचमुच चलती हैं, हर कनेक्शन की प्रतीक्षा, और प्लेटफ़ॉर्म बदलने के लिए कम से कम आधा घंटा। आपको कुल समय, हर चरण और नक्शे पर खिंचा हुआ पूरा रूट मिलता है।',
    'home.planner.li1': 'हर चरण में ट्रेन नंबर, नाम, समय और चलने के दिन दिखते हैं।',
    'home.planner.li2': 'उसके नीचे उस जोड़ी की हर सीधी ट्रेन — आज वाली पहले, बाकी समेटी हुई।',
    'home.planner.li3': 'IRCTC का बुकिंग लिंक, विवरण कॉपी करने की सुविधा के साथ, और अनारक्षित लोकल ट्रेन होने पर अलग सूचना।',
    'home.planner.cta': 'नई दिल्ली → मुंबई सेंट्रल देखें',
    'home.planner.caption': 'नई दिल्ली → मुंबई सेंट्रल: 15 घं 40 मि, सीधी, रूट हर स्टॉप के साथ दिखाया गया।',
    'home.planner.imgAlt': 'नई दिल्ली से मुंबई सेंट्रल की नियोजित यात्रा: 12952 तेजस राजधानी से 15 घं 40 मि सीधी, नक्शे पर नीली रेखा के रूप में।',
    'home.assistant.tag': 'रेलइंडिया से पूछें',
    'home.assistant.h2': 'ऐसा सहायक जो इंटरनेट नहीं, समय-सारणी पढ़ता है',
    'home.assistant.p': 'सीधी-सादी भाषा में पूछिए। सहायक वही समय-सारणी देखता है जो नक्शा इस्तेमाल करता है — स्टेशन के नाम पहचानना, सीधी ट्रेनें बताना, यात्रा बनाना — और हर खोज आपके सामने दिखाता जाता है। किसी रूट का जवाब नीचे के नक्शे को भी बदल देता है।',
    'home.assistant.ask1': 'दिल्ली से गोवा सबसे तेज़ कैसे पहुँचें?',
    'home.assistant.ask2': 'हावड़ा → पुरी सीधी ट्रेनें?',
    'home.assistant.ask3': 'बेंगलुरु से 6 घंटे में कहाँ पहुँच सकते हैं?',
    'home.assistant.li1': 'न API key, न कोई अकाउंट: सहायक साइट के अपने AI पर चलता है।',
    'home.assistant.li2': 'यह कभी मनगढ़ंत ट्रेन नहीं बताता — डेटा में न हो तो साफ़ कह देता है।',
    'home.assistant.cta': 'सवाल पूछें',
    'home.assistant.caption': 'हर जवाब उन खोजों से बनता है जिन्हें आप एक-एक करके चलते देख सकते हैं।',
    'home.assistant.imgAlt': 'रेलइंडिया से पूछें पैनल, हावड़ा से पुरी की सीधी ट्रेनों का जवाब देते हुए — समय और चलने के दिनों के साथ चार ट्रेनें।',
    'home.notes.source.h3': 'समय-सारणी कहाँ से आती है',
    'home.notes.source.p': 'भारतीय रेल का सामुदायिक GTFS फ़ीड, <a href="https://github.com/Neo2308/indianrailways-gtfs" target="_blank" rel="noopener">Neo2308</a> द्वारा बनाया गया और <a href="https://github.com/reclaimchennai/India_GTFS" target="_blank" rel="noopener">India_GTFS</a> द्वारा पैकेज किया गया। यह भारतीय रेल का आधिकारिक डेटा नहीं है<span id="feedDate"></span>।',
    'home.notes.colours.h3': 'रंग कैसे तय होते हैं',
    'home.notes.colours.p': 'हर चरण एक ही ट्रेन के दो स्टॉप के बीच की सबसे तेज़ निर्धारित यात्रा है, और हर बदलाव पर 30 मिनट जोड़ दिए जाते हैं। कनेक्शन की प्रतीक्षा नहीं गिनी जाती, इसलिए नक्शा एक आम दिन का आशावादी अनुमान है, कोई गारंटी नहीं।',
    'home.notes.before.h3': 'यात्रा से पहले',
    'home.notes.before.p': 'समय, किराया, सीट उपलब्धता और लाइव रनिंग IRCTC या NTES पर ज़रूर जाँच लें। आरक्षित टिकट IRCTC पर मिलते हैं; अनारक्षित लोकल ट्रेनों के टिकट स्टेशन पर या RailOne ऐप में लिए जाते हैं।',
    'home.faq.tag': 'सामान्य प्रश्न',
    'home.faq.h2': 'अक्सर पूछे जाने वाले सवाल',
    'home.faq.intro': 'नक्शा क्या बता सकता है, क्या नहीं, और ये आँकड़े कहाँ से आते हैं।',
    'home.faq.q1': 'क्या ये समय यात्रा की योजना बनाने लायक सटीक हैं?',
    'home.faq.a1': 'रंगीन नक्शा एक अनुमान है। यह दो स्टॉप के बीच की सबसे तेज़ निर्धारित यात्रा लेता है और हर बदलाव पर 30 मिनट जोड़ता है, लेकिन असली कनेक्शन की प्रतीक्षा नहीं करता और यह भी नहीं देखता कि ट्रेन किन दिनों चलती है — इसलिए दूर का कोई बिंदु ज़रूरत से ज़्यादा आशावादी हो सकता है। यात्रा प्लानर सख़्त है: गंतव्य और तारीख दीजिए, तो वह सिर्फ़ उन्हीं दिनों चलने वाली ट्रेनें लेता है, हर प्रस्थान की प्रतीक्षा करता है और बदलाव के लिए कम से कम 30 मिनट रखता है। बुक करने से पहले IRCTC या NTES पर हमेशा पुष्टि कर लें।',
    'home.faq.q2': 'समय-सारणी कितनी ताज़ा है?',
    'home.faq.a2': 'यह भारतीय रेल के एक सामुदायिक GTFS फ़ीड<span id="faqFeed"></span> से आती है, जिसे एक छोटी नेटवर्क फ़ाइल में बदलकर सर्वर मेमोरी में रखता है। जिन स्पेशल ट्रेनों का कैलेंडर ख़त्म हो चुका है, उन्हें हटा दिया जाता है। यह फ़ीड आधिकारिक नहीं है और इसमें कुछ ट्रेनें छूट भी जाती हैं — जैसे वंदे भारत 22439 नई दिल्ली–कटरा — इसलिए किसी ट्रेन का न दिखना डेटा की कमी मानिए, यह सबूत नहीं कि वह चलती ही नहीं।',
    'home.faq.q3': 'रंगों का क्या मतलब है?',
    'home.faq.a3': 'रंग आपके चुने हुए स्टेशन से यात्रा समय दिखाता है: पहले एक-दो घंटे के भीतर गहरा लाल, दो से आठ घंटे तक नारंगी, और 36 घंटे या उससे आगे तक हल्का पीला। चिप्स और स्लाइडर नक्शे को उतने समय तक सीमित कर देते हैं जितना आपके पास है, जिससे साफ़ दिखता है कि एक लंबा वीकेंड या रातभर की ट्रेन आपको कहाँ तक ले जा सकती है।',
    'home.faq.q4': 'क्या यहाँ टिकट बुक हो सकते हैं?',
    'home.faq.a4': 'नहीं। रेलइंडिया सिर्फ़ समय-सारणी पढ़ता है; इसमें न किराया है, न सीट उपलब्धता, न भुगतान। प्लानर की हर ट्रेन IRCTC के सर्च पेज से जुड़ी है, साथ में "विवरण कॉपी करें" बटन जो ट्रेन नंबर, स्टेशन कोड और तारीख कॉपी कर देता है, क्योंकि IRCTC लिंक से पहले से भरा नहीं जा सकता। EMU, MEMU और DEMU लोकल ट्रेनें आरक्षित होती ही नहीं — उनके टिकट स्टेशन पर या RailOne ऐप में लें।',
    'home.faq.q5': 'क्या सहायक के लिए API key चाहिए?',
    'home.faq.a5': 'नहीं। सहायक साइट के अपने AI पर सर्वर की तरफ़ चलता है, इसलिए कहीं साइन-अप करने की ज़रूरत नहीं। यह सिर्फ़ समय-सारणी से जवाब देता है, चार खोजों के ज़रिए — स्टेशन ढूँढ़ना, सीधी ट्रेनें, सबसे तेज़ यात्रा, और तय समय में पहुँच — और आप हर खोज को चलते देख सकते हैं। डेटा में जवाब न हो तो वह मनगढ़ंत ट्रेन बताने के बजाय साफ़ कह देता है।',
    'home.faq.q6': 'क्या मेरे बारे में कुछ सहेजा जाता है?',
    'home.faq.a6': 'न कोई अकाउंट है, न आपकी खोजों पर कोई नज़र। चैट का इतिहास सिर्फ़ आपके ब्राउज़र टैब में रहता है और टैब बंद करते ही मिट जाता है; सर्वर अनुरोधों के बीच कुछ नहीं रखता। आप जो लिंक साझा करते हैं उनमें सिर्फ़ स्टेशन कोड और तारीख होती है।',
    'home.faq.q7': 'क्या यह फ़ोन पर चलता है?',
    'home.faq.a7': 'हाँ। नक्शा, प्लानर और सहायक तीनों मोबाइल ब्राउज़र में चलते हैं। किसी स्टेशन पर टैप कीजिए तो यात्रा वहीं से शुरू होगी और देर तक दबाए रखिए तो वह गंतव्य बन जाएगा; पैनल नक्शे के ऊपर एक के नीचे एक आ जाते हैं, ताकि आप एक हाथ से यात्रा के चरण स्क्रॉल कर सकें।',
    'home.closing.h2': 'स्टेशन चुनिए। देश को सिमटते देखिए।',
    'home.closing.p': 'पूरा नेटवर्क, एक सेकंड में नए रंगों में।',
    'home.closing.cta': 'नक्शा खोलें',
    'home.footer.about': 'भारतीय रेल नेटवर्क का यात्रा-समय नक्शा, एक खुले समय-सारणी फ़ीड से बना। इस्तेमाल मुफ़्त, कोई अकाउंट नहीं, आपके बारे में कुछ सहेजा नहीं जाता।',
    'home.footer.explore': 'देखें',
    'home.footer.explore.map': 'नक्शा',
    'home.footer.explore.planner': 'यात्रा प्लानर',
    'home.footer.explore.assistant': 'रेलइंडिया से पूछें',
    'home.footer.explore.faq': 'सामान्य प्रश्न',
    'home.footer.data': 'डेटा',
    'home.footer.data.gtfs': 'GTFS फ़ीड स्रोत',
    'home.footer.data.package': 'India_GTFS पैकेज',
    'home.footer.data.ntes': 'लाइव रनिंग (NTES)',
    'home.footer.data.irctc': 'IRCTC पर बुक करें',
    'home.footer.contact': 'संपर्क',
    'home.footer.contact.bug': 'समस्या बताएँ',
    'home.footer.contact.correction': 'समय-सारणी में सुधार',
    'home.footer.contact.status': 'सेवा की स्थिति',
    'home.footer.copyright': '© <span id="year">2026</span> RailIndia',
    'home.footer.dataCredit': 'समय-सारणी डेटा © इसके योगदानकर्ता',
    'home.footer.mapCredit': 'बेसमैप © Esri · नक्शा रेंडरिंग Leaflet से',
    'home.footer.disclaimer': 'भारतीय रेल या IRCTC से कोई संबद्धता नहीं।',
    'home.feedDate': ', {date} का फ़ीड',
    'home.faqFeed': ' (इस साइट पर {date} वाला फ़ीड है)',
  },
};

const STORAGE_KEY = 'railindia-lang';

function detect() {
  const param = new URLSearchParams(location.search).get('lang');
  if (param && STRINGS[param]) return param;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && STRINGS[saved]) return saved;
  } catch { /* storage blocked: fall back to the browser */ }
  return (navigator.languages || [navigator.language || 'en']).some((l) => /^hi\b/i.test(l)) ? 'hi' : 'en';
}

let lang = detect();

export const getLang = () => lang;

export function t(key, vars) {
  const table = STRINGS[lang] || STRINGS.en;
  let text = table[key] ?? STRINGS.en[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

// Plural keys are written as `<key>_one` and `<key>_other`.
export const tn = (key, count, vars) => t(`${key}_${count === 1 ? 'one' : 'other'}`, { count, ...vars });

export function applyTranslations(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel)); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.setAttribute('title', t(el.dataset.i18nTitle)); });
  document.documentElement.lang = lang;
}

const listeners = new Set();
export const onLangChange = (fn) => { listeners.add(fn); };

export function setLang(code) {
  if (!STRINGS[code] || code === lang) return;
  lang = code;
  try { localStorage.setItem(STORAGE_KEY, code); } catch { /* ignore */ }
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) { url.searchParams.set('lang', code); history.replaceState(null, '', url); }
  applyTranslations();
  listeners.forEach((fn) => fn(code));
}

// Fills a <select> or a pair of buttons marked with data-lang-switch.
export function wireLanguageSwitch(root = document) {
  root.querySelectorAll('[data-lang-switch]').forEach((el) => {
    if (el.tagName === 'SELECT') {
      el.innerHTML = Object.entries(LANGS).map(([code, name]) => `<option value="${code}">${name}</option>`).join('');
      el.value = lang;
      el.addEventListener('change', () => setLang(el.value));
      onLangChange((code) => { el.value = code; });
    } else {
      el.addEventListener('click', () => setLang(el.dataset.langSwitch));
      const mark = (code) => el.setAttribute('aria-pressed', String(code === el.dataset.langSwitch));
      mark(lang);
      onLangChange(mark);
    }
  });
}
