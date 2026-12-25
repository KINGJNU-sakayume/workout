const $ = (cap, inner) => `<div><p class="cap">${cap}</p>${inner}</div>`
const tri = (w = 18) => `<svg width="${w}" height="${w * 2 / 3}" viewBox="0 0 18 12"><path d="M1.5 1.5h15L9 10.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`
const check = (c = 'currentColor', s = 18) => `<svg style="margin:0 6px 0 0;vertical-align:-3px" width="${s}" height="${s}" viewBox="0 0 18 18" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5l4 4 8-9"/></svg>`
const tick = `<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5l4 4 8-9"/></svg>`
const TABS = [['오늘', 'M3 9v6M6 6.5v11M18 6.5v11M21 9v6M6 12h12'], ['달력', 'M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4'], ['루틴', 'M4 9a8 8 0 0 1 14-2.5M20 15a8 8 0 0 1-14 2.5M18.5 3v4h-4M5.5 21v-4h4'], ['설정', 'M4 8h9M19 8h1M4 16h1M11 16h9']]
const tabs = (on) => `<div class="tabs">${TABS.map(([n, d], i) => `<div class="${i === on ? 'on' : ''}"><svg width="26" height="26" viewBox="0 0 24 24"><path d="${d}"/>${i === 3 ? '<circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>' : ''}</svg>${n}</div>`).join('')}</div>`
const tabbed = (on, x) => `<div class="phone"><div class="body">${x}</div>${tabs(on)}</div>`
const today = (name, x) => tabbed(0, `<div class="head1">오늘은<u>${name}</u>${tri()}</div>${x}`)
const list = (rows, style = '') => `<div class="list" style="${style}">${rows.map(([a, b]) => `<div>${a}<span class="num">${b}</span></div>`).join('')}</div>`
const solo = (done) => `<div class="solo"><div>${done ? check() : ''}인클라인 걷기${tri(12)}<div class="small">6%, 4.5km/h, 60분</div></div><span class="link">${done ? '한 번 더' : '따로 시작'}</span></div>`
const start = '<div class="big">운동 시작</div>'
const three = (v) => `<div class="three">${v.map(([n, u, l]) => `<div><div class="num">${n}<span> ${u}</span></div><div class="small">${l}</div></div>`).join('')}</div>`
const row = (kind, speed, min, label) => `<div class="row ${kind}"><i>${kind === 'done' ? tick : ''}</i><div class="num">${speed}<span> km/h</span>${min}<span> 분</span></div>${label}</div>`
const running = (time, rows, panel) => `<div class="phone"><div class="body" style="padding-bottom:0"><div class="top"><span>러닝</span><span class="num">${time}</span></div><div class="bar"></div><h1>실내 달리기</h1><div class="about"><span>지난번 35분</span><span class="link">메모</span></div>${rows}</div>${panel}</div>`
const watch = (x, bg = '#000') => `<div class="watch"><div class="face" style="background:${bg}">${x}</div></div>`
const show = (html) => { document.body.innerHTML = `<div class="sheet">${html}</div>` }
