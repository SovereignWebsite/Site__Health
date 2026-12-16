/* sg-obs v1.4.1: as v1.4.0, with the "What this page sent" panel made keyboard friendly. Nothing sent changes.
 *
 * From SovereignWebsite/Site__Template__Observability (cl-8.health.observability@dinis). Changes from v1.4.0, found
 * by cl-8.programme.dev on the Elbow and Shoulder sites:
 *   - Closing the panel (its Close button, the Escape key or the opening button again) returns focus to the element
 *     that was focused when it opened (normally the "What this page sent" button), if that element is still on the page.
 *   - The Escape key closes the panel while it is open; the listener is removed when it closes.
 * Everything else is v1.4.0 (visitor id lifetime, Do Not Track and GPC), v1.3.1, v1.2.0 and v1.1.0: read their headers.
 */
(function () {
  'use strict'
  var api = { sent: function () { return [] }, event: function () { return false }, version: '1.4.1' }
  window.SGObs = api
  try {
    var el = document.getElementById('sg-obs-config')
    var c = window.SG_OBS_CONFIG || (el ? JSON.parse(el.textContent) : null)
    if (!c) return
    var nav = navigator
    var OFF = c.pause_key || 'sg.obs.off'
    var dnt = nav.doNotTrack === '1' || window.doNotTrack === '1' || nav.globalPrivacyControl === true
    var live = !!(c.enabled && c.endpoint && c.vault_id && c.lanes && c.lanes.length && c.recipient && c.recipient.encrypt &&
      (c.hosts || []).indexOf(location.host) >= 0 && window.crypto && crypto.subtle && window.fetch)
    var paused = function () { try { return localStorage.getItem(OFF) === '1' } catch (e) { return false } }
    var log = []                                            // this page load's notes, in memory only
    var whyNot = function () { return !live ? 'not sent: counting is off on this copy of the site' : dnt ? 'not sent: Do Not Track or Global Privacy Control is on' : paused() ? 'not sent: paused on this device' : '' }

    var hex = function (n) { return Array.prototype.map.call((window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(n)) : new Uint8Array(n), function (x) { return ('0' + x.toString(16)).slice(-2) }).join('') }
    var pv = hex(4)
    var cap = Math.min(10, c.cap || 4), ecap = Math.min(50, c.event_cap || 20), sent = 0, events = 0
    var path = (location.pathname.replace(/index\.html$/, '') || '/').slice(0, 200)
    var ua = nav.userAgent || ''
    var agent = nav.webdriver ? 'webdriver' : /HeadlessChrome|PhantomJS|Lighthouse/.test(ua) ? 'headless' : /Googlebot/i.test(ua) ? 'googlebot' : /bingbot/i.test(ua) ? 'bingbot' : /bot|crawl|spider|slurp/i.test(ua) ? 'bot' : ''
    var w = window.innerWidth || 1024
    var ref = ''; try { if (document.referrer) { var rh = new URL(document.referrer).host; ref = rh === location.host ? 'self' : rh.slice(0, 100) } } catch (e) { }
    var via = ''; try { var q = new URLSearchParams(location.search); via = q.get('via') || q.get('utm_campaign') || q.get('utm_source') || ''; via = /^[A-Za-z0-9._-]{1,40}$/.test(via) ? via.toLowerCase() : '' } catch (e) { }
    var step = function (x) { return Math.round(Math.max(0, Math.min(1, Number(x) || 0)) * 20) / 20 }
    var TZ = 'AD:Europe/Andorra|AE:Asia/Dubai|AF:Asia/Kabul|AG:America/Antigua|AI:America/Anguilla|AL:Europe/Tirane|AM:Asia/Yerevan|AO:Africa/Luanda|AQ:Antarctica/Casey,Antarctica/Davis,Antarctica/DumontDUrville,Antarctica/Mawson,Antarctica/McMurdo,Antarctica/Palmer,Antarctica/Rothera,Antarctica/South_Pole,Antarctica/Syowa,Antarctica/Troll,Antarctica/Vostok|AR:America/Argentina/Buenos_Aires,America/Argentina/Catamarca,America/Argentina/ComodRivadavia,America/Argentina/Cordoba,America/Argentina/Jujuy,America/Argentina/La_Rioja,America/Argentina/Mendoza,America/Argentina/Rio_Gallegos,America/Argentina/Salta,America/Argentina/San_Juan,America/Argentina/San_Luis,America/Argentina/Tucuman,America/Argentina/Ushuaia,America/Buenos_Aires,America/Catamarca,America/Cordoba,America/Jujuy,America/Mendoza,America/Rosario|AS:Pacific/Pago_Pago,Pacific/Samoa,US/Samoa|AT:Europe/Vienna|AU:Antarctica/Macquarie,Australia/ACT,Australia/Adelaide,Australia/Brisbane,Australia/Broken_Hill,Australia/Canberra,Australia/Currie,Australia/Darwin,Australia/Eucla,Australia/Hobart,Australia/LHI,Australia/Lindeman,Australia/Lord_Howe,Australia/Melbourne,Australia/NSW,Australia/North,Australia/Perth,Australia/Queensland,Australia/South,Australia/Sydney,Australia/Tasmania,Australia/Victoria,Australia/West,Australia/Yancowinna|AW:America/Aruba|AX:Europe/Mariehamn|AZ:Asia/Baku|BA:Europe/Sarajevo|BB:America/Barbados|BD:Asia/Dacca,Asia/Dhaka|BE:Europe/Brussels|BF:Africa/Ouagadougou|BG:Europe/Sofia|BH:Asia/Bahrain|BI:Africa/Bujumbura|BJ:Africa/Porto-Novo|BL:America/St_Barthelemy|BM:Atlantic/Bermuda|BN:Asia/Brunei|BO:America/La_Paz|BQ:America/Kralendijk|BR:America/Araguaina,America/Bahia,America/Belem,America/Boa_Vista,America/Campo_Grande,America/Cuiaba,America/Eirunepe,America/Fortaleza,America/Maceio,America/Manaus,America/Noronha,America/Porto_Acre,America/Porto_Velho,America/Recife,America/Rio_Branco,America/Santarem,America/Sao_Paulo,Brazil/Acre,Brazil/DeNoronha,Brazil/East,Brazil/West|BS:America/Nassau|BT:Asia/Thimbu,Asia/Thimphu|BW:Africa/Gaborone|BY:Europe/Minsk|BZ:America/Belize|CA:America/Atikokan,America/Blanc-Sablon,America/Cambridge_Bay,America/Coral_Harbour,America/Creston,America/Dawson,America/Dawson_Creek,America/Edmonton,America/Fort_Nelson,America/Glace_Bay,America/Goose_Bay,America/Halifax,America/Inuvik,America/Iqaluit,America/Moncton,America/Montreal,America/Nipigon,America/Pangnirtung,America/Rainy_River,America/Rankin_Inlet,America/Regina,America/Resolute,America/St_Johns,America/Swift_Current,America/Thunder_Bay,America/Toronto,America/Vancouver,America/Whitehorse,America/Winnipeg,America/Yellowknife,Canada/Atlantic,Canada/Central,Canada/Eastern,Canada/Mountain,Canada/Newfoundland,Canada/Pacific,Canada/Saskatchewan,Canada/Yukon|CC:Indian/Cocos|CD:Africa/Kinshasa,Africa/Lubumbashi|CF:Africa/Bangui|CG:Africa/Brazzaville|CH:Europe/Zurich|CI:Africa/Abidjan|CK:Pacific/Rarotonga|CL:America/Coyhaique,America/Punta_Arenas,America/Santiago,Chile/Continental,Chile/EasterIsland,Pacific/Easter|CM:Africa/Douala|CN:Asia/Chongqing,Asia/Chungking,Asia/Harbin,Asia/Kashgar,Asia/Shanghai,Asia/Urumqi,PRC|CO:America/Bogota|CR:America/Costa_Rica|CU:America/Havana,Cuba|CV:Atlantic/Cape_Verde|CW:America/Curacao|CX:Indian/Christmas|CY:Asia/Famagusta,Asia/Nicosia,Europe/Nicosia|CZ:Europe/Prague|DE:Europe/Berlin,Europe/Busingen|DJ:Africa/Djibouti|DK:Europe/Copenhagen|DM:America/Dominica|DO:America/Santo_Domingo|DZ:Africa/Algiers|EC:America/Guayaquil,Pacific/Galapagos|EE:Europe/Tallinn|EG:Africa/Cairo,Egypt|EH:Africa/El_Aaiun|ER:Africa/Asmara,Africa/Asmera|ES:Africa/Ceuta,Atlantic/Canary,Europe/Madrid|ET:Africa/Addis_Ababa|FI:Europe/Helsinki|FJ:Pacific/Fiji|FK:Atlantic/Stanley|FM:Pacific/Chuuk,Pacific/Kosrae,Pacific/Pohnpei,Pacific/Ponape,Pacific/Truk,Pacific/Yap|FO:Atlantic/Faeroe,Atlantic/Faroe|FR:Europe/Paris|GA:Africa/Libreville|GB:Europe/Belfast,Europe/London,GB,GB-Eire|GD:America/Grenada|GE:Asia/Tbilisi|GF:America/Cayenne|GG:Europe/Guernsey|GH:Africa/Accra|GI:Europe/Gibraltar|GL:America/Danmarkshavn,America/Godthab,America/Nuuk,America/Scoresbysund,America/Thule|GM:Africa/Banjul|GN:Africa/Conakry|GP:America/Guadeloupe|GQ:Africa/Malabo|GR:Europe/Athens|GS:Atlantic/South_Georgia|GT:America/Guatemala|GU:Pacific/Guam|GW:Africa/Bissau|GY:America/Guyana|HK:Asia/Hong_Kong,Hongkong|HN:America/Tegucigalpa|HR:Europe/Zagreb|HT:America/Port-au-Prince|HU:Europe/Budapest|ID:Asia/Jakarta,Asia/Jayapura,Asia/Makassar,Asia/Pontianak,Asia/Ujung_Pandang|IE:Eire,Europe/Dublin|IL:Asia/Jerusalem,Asia/Tel_Aviv,Israel|IM:Europe/Isle_of_Man|IN:Asia/Calcutta,Asia/Kolkata|IO:Indian/Chagos|IQ:Asia/Baghdad|IR:Asia/Tehran,Iran|IS:Atlantic/Reykjavik,Iceland|IT:Europe/Rome|JE:Europe/Jersey|JM:America/Jamaica,Jamaica|JO:Asia/Amman|JP:Asia/Tokyo,Japan|KE:Africa/Nairobi|KG:Asia/Bishkek|KH:Asia/Phnom_Penh|KI:Pacific/Enderbury,Pacific/Kanton,Pacific/Kiritimati,Pacific/Tarawa|KM:Indian/Comoro|KN:America/St_Kitts|KP:Asia/Pyongyang|KR:Asia/Seoul,ROK|KW:Asia/Kuwait|KY:America/Cayman|KZ:Asia/Almaty,Asia/Aqtau,Asia/Aqtobe,Asia/Atyrau,Asia/Oral,Asia/Qostanay,Asia/Qyzylorda|LA:Asia/Vientiane|LB:Asia/Beirut|LC:America/St_Lucia|LI:Europe/Vaduz|LK:Asia/Colombo|LR:Africa/Monrovia|LS:Africa/Maseru|LT:Europe/Vilnius|LU:Europe/Luxembourg|LV:Europe/Riga|LY:Africa/Tripoli,Libya|MA:Africa/Casablanca|MC:Europe/Monaco|MD:Europe/Chisinau,Europe/Tiraspol|ME:Europe/Podgorica|MF:America/Marigot|MG:Indian/Antananarivo|MH:Kwajalein,Pacific/Kwajalein,Pacific/Majuro|MK:Europe/Skopje|ML:Africa/Bamako,Africa/Timbuktu|MM:Asia/Rangoon,Asia/Yangon|MN:Asia/Choibalsan,Asia/Hovd,Asia/Ulaanbaatar,Asia/Ulan_Bator|MO:Asia/Macao,Asia/Macau|MP:Pacific/Saipan|MQ:America/Martinique|MR:Africa/Nouakchott|MS:America/Montserrat|MT:Europe/Malta|MU:Indian/Mauritius|MV:Indian/Maldives|MW:Africa/Blantyre|MX:America/Bahia_Banderas,America/Cancun,America/Chihuahua,America/Ciudad_Juarez,America/Ensenada,America/Hermosillo,America/Matamoros,America/Mazatlan,America/Merida,America/Mexico_City,America/Monterrey,America/Ojinaga,America/Santa_Isabel,America/Tijuana,Mexico/BajaNorte,Mexico/BajaSur,Mexico/General|MY:Asia/Kuala_Lumpur,Asia/Kuching|MZ:Africa/Maputo|NA:Africa/Windhoek|NC:Pacific/Noumea|NE:Africa/Niamey|NF:Pacific/Norfolk|NG:Africa/Lagos|NI:America/Managua|NL:Europe/Amsterdam|NO:Atlantic/Jan_Mayen,Europe/Oslo|NP:Asia/Kathmandu,Asia/Katmandu|NR:Pacific/Nauru|NU:Pacific/Niue|NZ:NZ,NZ-CHAT,Pacific/Auckland,Pacific/Chatham|OM:Asia/Muscat|PA:America/Panama|PE:America/Lima|PF:Pacific/Gambier,Pacific/Marquesas,Pacific/Tahiti|PG:Pacific/Bougainville,Pacific/Port_Moresby|PH:Asia/Manila|PK:Asia/Karachi|PL:Europe/Warsaw,Poland|PM:America/Miquelon|PN:Pacific/Pitcairn|PR:America/Puerto_Rico|PS:Asia/Gaza,Asia/Hebron|PT:Atlantic/Azores,Atlantic/Madeira,Europe/Lisbon,Portugal|PW:Pacific/Palau|PY:America/Asuncion|QA:Asia/Qatar|RE:Indian/Reunion|RO:Europe/Bucharest|RS:Europe/Belgrade|RU:Asia/Anadyr,Asia/Barnaul,Asia/Chita,Asia/Irkutsk,Asia/Kamchatka,Asia/Khandyga,Asia/Krasnoyarsk,Asia/Magadan,Asia/Novokuznetsk,Asia/Novosibirsk,Asia/Omsk,Asia/Sakhalin,Asia/Srednekolymsk,Asia/Tomsk,Asia/Ust-Nera,Asia/Vladivostok,Asia/Yakutsk,Asia/Yekaterinburg,Europe/Astrakhan,Europe/Kaliningrad,Europe/Kirov,Europe/Moscow,Europe/Samara,Europe/Saratov,Europe/Ulyanovsk,Europe/Volgograd,W-SU|RW:Africa/Kigali|SA:Asia/Riyadh|SB:Pacific/Guadalcanal|SC:Indian/Mahe|SD:Africa/Khartoum|SE:Europe/Stockholm|SG:Asia/Singapore,Singapore|SH:Atlantic/St_Helena|SI:Europe/Ljubljana|SJ:Arctic/Longyearbyen|SK:Europe/Bratislava|SL:Africa/Freetown|SM:Europe/San_Marino|SN:Africa/Dakar|SO:Africa/Mogadishu|SR:America/Paramaribo|SS:Africa/Juba|ST:Africa/Sao_Tome|SV:America/El_Salvador|SX:America/Lower_Princes|SY:Asia/Damascus|SZ:Africa/Mbabane|TC:America/Grand_Turk|TD:Africa/Ndjamena|TF:Indian/Kerguelen|TG:Africa/Lome|TH:Asia/Bangkok|TJ:Asia/Dushanbe|TK:Pacific/Fakaofo|TL:Asia/Dili|TM:Asia/Ashgabat,Asia/Ashkhabad|TN:Africa/Tunis|TO:Pacific/Tongatapu|TR:Asia/Istanbul,Europe/Istanbul,Turkey|TT:America/Port_of_Spain|TV:Pacific/Funafuti|TW:Asia/Taipei,ROC|TZ:Africa/Dar_es_Salaam|UA:Europe/Kiev,Europe/Kyiv,Europe/Simferopol,Europe/Uzhgorod,Europe/Zaporozhye|UG:Africa/Kampala|UM:Pacific/Midway,Pacific/Wake|US:America/Adak,America/Anchorage,America/Atka,America/Boise,America/Chicago,America/Denver,America/Detroit,America/Fort_Wayne,America/Indiana/Indianapolis,America/Indiana/Knox,America/Indiana/Marengo,America/Indiana/Petersburg,America/Indiana/Tell_City,America/Indiana/Vevay,America/Indiana/Vincennes,America/Indiana/Winamac,America/Indianapolis,America/Juneau,America/Kentucky/Louisville,America/Kentucky/Monticello,America/Knox_IN,America/Los_Angeles,America/Louisville,America/Menominee,America/Metlakatla,America/New_York,America/Nome,America/North_Dakota/Beulah,America/North_Dakota/Center,America/North_Dakota/New_Salem,America/Phoenix,America/Shiprock,America/Sitka,America/Yakutat,Navajo,Pacific/Honolulu,Pacific/Johnston,US/Alaska,US/Aleutian,US/Arizona,US/Central,US/East-Indiana,US/Eastern,US/Hawaii,US/Indiana-Starke,US/Michigan,US/Mountain,US/Pacific|UY:America/Montevideo|UZ:Asia/Samarkand,Asia/Tashkent|VA:Europe/Vatican|VC:America/St_Vincent|VE:America/Caracas|VG:America/Tortola|VI:America/St_Thomas,America/Virgin|VN:Asia/Ho_Chi_Minh,Asia/Saigon|VU:Pacific/Efate|WF:Pacific/Wallis|WS:Pacific/Apia|YE:Asia/Aden|YT:Indian/Mayotte|ZA:Africa/Johannesburg|ZM:Africa/Lusaka|ZW:Africa/Harare'
    var country = ''
    if (c.country === true) { try { var zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; TZ.split('|').some(function (g) { var p = g.split(':'); if ((',' + p[1] + ',').indexOf(',' + zone + ',') >= 0) { country = p[0]; return true } }) } catch (e) { } }
    if (!/^[A-Z]{2}$/.test(country)) country = ''
    var VID = c.visitor_key || 'sg.obs.vid'
    var DAYS = Math.max(1, Math.min(365, Math.round(Number(c.visitor_days) || 30)))
    var today = function () { return new Date().toISOString().slice(0, 10) }
    if (dnt) { try { localStorage.removeItem(VID) } catch (e) { } }   // Do Not Track or GPC: no stored id at all
    var visitor = function () {                              // read or make the id, only when a note is really sent
      if (c.visitor !== true || whyNot()) return ''
      try {
        var rec = null; try { rec = JSON.parse(localStorage.getItem(VID) || 'null') } catch (e) { rec = null }
        var ok = rec && typeof rec === 'object' && /^[0-9a-f]{16}$/.test(rec.id || '') && /^\d{4}-\d{2}-\d{2}$/.test(rec.made || '')
        var age = ok ? (Date.parse(today()) - Date.parse(rec.made)) / 86400000 : Infinity
        if (!ok || !(age >= 0 && age < DAYS)) { rec = { id: hex(8), made: today() }; localStorage.setItem(VID, JSON.stringify(rec)) }
        return rec.id
      } catch (e) { return '' }
    }
    var common = function (type) {
      var e = { v: 1, type: type, site: c.site, path: path, pv: pv, ref: ref, screen: w < 600 ? 'phone' : w < 1000 ? 'tablet' : 'desktop' }
      if (country) e.country = country
      var vid = visitor(); if (vid) e.vid = vid
      if (c.version) e.ver = String(c.version).slice(0, 20)
      if (via) e.via = via
      if (agent) e.agent = agent
      return e
    }

    var b64 = function (bytes) { var s = '', a = new Uint8Array(bytes); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s) }
    var der = function (pem) { var b = atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o.buffer }
    var pubP = null
    var seal = function (text) {
      var S = crypto.subtle
      pubP = pubP || S.importKey('spki', der(c.recipient.encrypt), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
      return Promise.all([pubP, S.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])]).then(function (k) {
        var iv = crypto.getRandomValues(new Uint8Array(12))
        return Promise.all([S.encrypt({ name: 'AES-GCM', iv: iv, tagLength: 128 }, k[1], new TextEncoder().encode(text)),
          S.exportKey('raw', k[1]).then(function (raw) { return S.encrypt({ name: 'RSA-OAEP' }, k[0], raw) })]).then(function (r) {
          return btoa(btoa(JSON.stringify({ v: 2, w: b64(r[1]), i: b64(iv), c: b64(r[0]) })))   // the lane takes base64 of the .enc text
        })
      })
    }
    var record = function (ev, status) {
      var item = { at: new Date().toISOString().slice(11, 19) + 'Z', status: status, note: JSON.parse(JSON.stringify(ev)) }
      log.push(item); if (log.length > 100) log.shift()
      try { document.dispatchEvent(new CustomEvent('sg:obs.sent', { detail: item })) } catch (e) { }
      redraw()
      return item
    }
    var send = function (ev) {
      var no = whyNot()
      if (!no && sent >= cap + ecap) no = 'not sent: the limit for this page load was reached'
      var item = record(ev, no || 'sealing')
      if (no) return false
      sent++
      seal(JSON.stringify(ev)).then(function (payload) {
        var L = c.lanes, start = Math.floor(Math.random() * L.length), i = 0
        var next = function () {
          if (i >= L.length) { item.status = 'not delivered: every lane refused'; redraw(); return }
          var token = L[(start + i++) % L.length]
          return fetch(c.endpoint + '/api/vault/append/write/' + c.vault_id, {
            method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ append_token: token, payload: payload })
          }).then(function (r) {
            if (r.status === 507 || r.status === 404 || r.status >= 500) return next()
            item.status = r.ok ? 'sealed and sent' : 'not delivered (' + r.status + ')'; redraw()
          })
        }
        return next()
      }).catch(function () { item.status = 'not delivered'; redraw() })
      return true
    }

    // Reading: what the site's own tools already measured on this page (the newsroom's strip and meter)
    var reading = null, meter = {}
    window.addEventListener('sgit-reading', function (ev) { var d = ev.detail || {}; if (!d.path || d.path === path || d.path === location.pathname) reading = { scrolled: step(d.scrolled), read: step(d.read) } })
    document.addEventListener('sg:meter.rated', function (ev) { var d = ev.detail || {}; if (/^(useful|more|detail)$/.test(d.field) && d.value >= 1 && d.value <= 5) meter[d.field] = Math.round(d.value) })
    document.addEventListener('sg:meter.declined', function (ev) { var d = ev.detail || {}; if (/^[a-z_-]{1,30}$/.test(String(d.reason || ''))) meter.declined = d.reason })
    var sectionsRead = function () {
      var r = c.reading; if (!r || !r.store) return null
      try {
        if (r.paused && localStorage.getItem(r.paused)) return null
        var p = (JSON.parse(localStorage.getItem(r.store) || 'null') || {}).pages || {}
        var rec = p[path] || p[location.pathname]; if (!rec || !rec.sections) return null
        var wpm = r.wpm || 300, out = []
        rec.sections.forEach(function (s) {
          var words = s.words || 0, done = s.mark === 'read' || (words > 0 && ((s.ms || 0) >= words / wpm * 60000 || (s.pw || 0) >= words))
          if (done && /^[A-Za-z0-9_-]{1,64}$/.test(String(s.id))) out.push(String(s.id))
        })
        return { read: out.slice(0, 60), of: Math.min(rec.sections.length, 999) }
      } catch (e) { return null }
    }
    var visibleMs = 0, since = document.visibilityState === 'visible' ? performance.now() : null, maxScroll = 0
    var scrolled = function () { var h = document.documentElement, all = Math.max(1, h.scrollHeight - window.innerHeight); maxScroll = Math.max(maxScroll, Math.min(1, (window.scrollY || h.scrollTop) / all)) }
    window.addEventListener('scroll', scrolled, { passive: true })
    var readNote = function () {
      var ms = visibleMs + (since !== null ? performance.now() - since : 0)
      var ev = common('read'); ev.visible_s = Math.min(3600, Math.round(ms / 1000)); ev.scroll = step(maxScroll)
      if (reading) { ev.scrolled = reading.scrolled; ev.read = reading.read }
      var s = sectionsRead(); if (s) ev.sections = s
      if (Object.keys(meter).length) ev.meter = JSON.parse(JSON.stringify(meter))
      return ev
    }
    var viewed = false, finished = false
    var view = function () { if (viewed) return; viewed = true; send(common('view')) }
    var finish = function () {
      if (since !== null) { visibleMs += performance.now() - since; since = null }
      if (finished) return
      finished = true; scrolled(); send(readNote())
    }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') since = performance.now(); else finish() })
    window.addEventListener('pagehide', finish)
    if (document.readyState === 'complete') setTimeout(view, 0); else window.addEventListener('load', view)

    api.sent = function () { return JSON.parse(JSON.stringify(log)) }
    api.event = function (name, value) {
      if (typeof name !== 'string' || !/^[a-z][a-z0-9_.-]{0,39}$/.test(name)) return false
      if (value != null && (typeof value !== 'string' || !/^[a-z0-9_.-]{1,24}$/.test(value))) return false
      if (events >= ecap) return false
      events++
      var ev = common('event'); ev.name = name; if (value != null) ev.value = value
      return send(ev)
    }

    // The reader's controls: the Pause switch (v1.0.0) and the transparency panel (v1.1.0)
    var panel = null, list = null, opener = null
    var onKey = function (e) { if (panel && (e.key === 'Escape' || e.key === 'Esc')) { e.preventDefault(); openPanel() } }
    var row = function (label, item) {
      var box = document.createElement('div'); box.style.cssText = 'border-top:1px solid rgba(127,127,127,.35);padding:8px 0'
      var h = document.createElement('div'); h.style.cssText = 'font-weight:600'; h.textContent = label
      var pre = document.createElement('pre'); pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;margin:4px 0 0;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace'
      pre.textContent = JSON.stringify(item, null, 1)
      box.appendChild(h); box.appendChild(pre); return box
    }
    var redraw = function () {
      if (!list) return
      list.textContent = ''
      log.forEach(function (it) { list.appendChild(row(it.at + ' · ' + it.note.type + ' · ' + it.status, it.note)) })
      if (!finished) list.appendChild(row('When you leave this page · read · ' + (whyNot() || 'will be sealed and sent'), readNote()))
      if (!log.length && finished) list.appendChild(document.createTextNode('Nothing has been sent from this page.'))
    }
    var openPanel = function () {
      if (panel) {
        panel.remove(); panel = null; list = null; document.removeEventListener('keydown', onKey)
        var o = opener; opener = null
        if (o && o.focus && document.body.contains(o)) o.focus()
        return
      }
      opener = document.activeElement
      panel = document.createElement('aside'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'What this page sent')
      panel.style.cssText = 'position:fixed;top:0;right:0;bottom:0;width:min(420px,100vw);overflow:auto;z-index:2147483000;padding:16px;box-sizing:border-box;background:Canvas;color:CanvasText;border-left:1px solid rgba(127,127,127,.5);box-shadow:-4px 0 16px rgba(0,0,0,.2);font:14px/1.45 system-ui,sans-serif'
      var close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close'; close.style.cssText = 'float:right;font:inherit'; close.onclick = openPanel
      var h = document.createElement('h2'); h.style.cssText = 'font-size:1.1em;margin:0 0 8px'; h.textContent = 'What this page sent'
      var p = document.createElement('p'); p.style.cssText = 'margin:0 0 8px'
      p.textContent = 'Each note below is shown exactly as it was before your browser sealed it to our key and sent it to a write-only box in an encrypted vault. Nobody but us can open it. There is nothing else: no cookie, no IP address from us, no form contents. This list is kept in this page only and is gone when you leave. '
      var links = document.createElement('p'); links.style.cssText = 'margin:0 0 8px'
      ;[['How it works', c.about_url], ['Privacy', c.privacy_url]].forEach(function (l) { if (typeof l[1] === 'string' && (/^https:\/\//.test(l[1]) || /^\/(?!\/)/.test(l[1]) || !/[:\\]/.test(l[1]))) { var a = document.createElement('a'); a.href = l[1]; a.textContent = l[0]; links.appendChild(a); links.appendChild(document.createTextNode('  ')) } })
      var sw = document.createElement('p'); sw.setAttribute('data-sg-obs-switch', ''); sw.style.cssText = 'margin:0 0 8px'
      list = document.createElement('div')
      panel.appendChild(close); panel.appendChild(h); panel.appendChild(p); panel.appendChild(links); panel.appendChild(sw); panel.appendChild(list)
      document.body.appendChild(panel); document.addEventListener('keydown', onKey); drawSwitch(); redraw(); close.focus()
    }
    var drawSwitch = function () {
      Array.prototype.forEach.call(document.querySelectorAll('[data-sg-obs-switch]'), function (s) {
        s.textContent = ''
        var t = document.createElement('span')
        if (!live) { t.textContent = 'Page counting is off on this copy of the site.'; s.appendChild(t); return }
        if (dnt) { t.textContent = 'Page counting is off for you: your browser sends Do Not Track or Global Privacy Control, so nothing is sent. '; s.appendChild(t); return }
        t.textContent = paused() ? 'Page counting is paused on this device: nothing is sent. ' : (c.visitor === true ? 'Page counting is on: opening and leaving a page each send one sealed note with a random visitor code kept in this browser for up to ' + DAYS + ' days (it says nothing about who you are; Pause deletes it). ' : 'Page counting is on: opening and leaving a page each send one sealed, anonymous note. ')
        var b = document.createElement('button'); b.type = 'button'; b.className = 'sg-obs-btn'
        b.textContent = paused() ? 'Resume' : 'Pause'
        b.onclick = function () { try { if (paused()) localStorage.removeItem(OFF); else { localStorage.setItem(OFF, '1'); localStorage.removeItem(VID) } } catch (e) { } drawSwitch(); redraw() }
        s.appendChild(t); s.appendChild(b)
      })
      Array.prototype.forEach.call(document.querySelectorAll('[data-sg-obs-panel]'), function (s) {
        if (s.querySelector('button')) return
        var b = document.createElement('button'); b.type = 'button'; b.className = 'sg-obs-panel-btn'; b.textContent = c.panel_label || 'What this page sent'
        b.onclick = openPanel; s.appendChild(b)
      })
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', drawSwitch); else drawSwitch()
  } catch (e) { }
}())
