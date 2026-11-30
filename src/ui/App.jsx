/* The Vista dashboard on Chakra UI v3: the photo and its veil, the particle
   canvas, and the glass page over them — greeting, clock, date (the calendar)
   and weather (the week); search and quick capture; the tiles; the cards
   (Budget, Today from Rhythm, Tasks, Reminders, Gym, Recent, Vault); the
   footer. Everything it shows comes from the controller (src/dashboard.js,
   `ui` below); every tap goes back to it.

   The look is the one src/styles.css drew before the move, value for value.
   Two things it had to reproduce from the old cascade on purpose:
   - Obsidian's bare `button` rule still applies (inline-flex, centred,
     nowrap); Vista's reset only ever took away its ground, shadow, border,
     padding, margin, height, font and colour (btn() below).
   - Old rules that lost to that reset left no mark: an icon button's
     height is `auto` and its colour inherited, and the date under the clock
     is the page's 15px ink, as they were on screen.
   Shorthands and their longhands are never mixed in one style (Chakra can
   emit a shorthand after its longhand): `padding`, `margin`, `background`
   only; borders always as width + style + colour.

   Class names starting `vs-` are the hooks the tests, the harness and the
   drags use. The layout follows the pane's width (ui.state.narrow / mid),
   not the window's. */
import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { Box, Flex, Grid } from '@chakra-ui/react';
import { setIcon } from 'obsidian';
import { TONES, FONT } from './theme';

const D = require('../dates');
const S = require('../search');
const W = require('../weather');
const CAL = require('../calendar');
const RA = require('../rhythm-api');
const RH = require('../rhythm');
const NU = require('../nudge');
const TK = require('../tasks');
const BG = require('../budget');
const T = require('../tiles');
const B = require('../background');
const { fmtNum, fmtBytes } = require('../stats');

const Ctx = createContext(null);
const useV = () => useContext(Ctx);
const px = n => n + 'px';
const NUM = 'tabular-nums';
const ELLIPSIS = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

/* The tones for this look, plus what the pane and the device decide. */
function tonesFor(ui) {
  const st = ui.state;
  const mode = st.plain ? (st.dark ? 'plainDark' : 'plainLight') : 'glass';
  return Object.assign({}, TONES[mode], {
    mode, plain: st.plain, narrow: st.narrow, mid: st.mid, mobile: ui.isMobile, reduced: ui.reduced,
    blur: ui.isMobile ? '14px' : '20px',
  });
}

/* ---- building blocks ----------------------------------------------------- */

/* What Vista's reset took off Obsidian's <button>; padding and margin are
   given whole by each button. */
function btn(t, padding, margin) {
  return {
    background: 'transparent', boxShadow: 'none', borderWidth: '0', padding: padding || '0', margin: margin || '0', height: 'auto',
    fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 'inherit', fontStyle: 'inherit', lineHeight: 'inherit', fontVariantNumeric: 'normal',
    color: 'inherit', cursor: 'pointer', appearance: 'none', WebkitAppearance: 'none',
    _focusVisible: { outline: `2px solid ${t.accent}`, outlineOffset: '2px' },
  };
}

/* Frosted glass: translucent fill, backdrop blur, hairline, top-edge shine. */
function glass(t) {
  return {
    background: t.glass, backdropFilter: `blur(${t.blur}) saturate(160%)`,
    borderWidth: '1px', borderStyle: 'solid', borderColor: t.line,
    boxShadow: `${t.shadow}, inset 0 1px 0 ${t.shine}`,
  };
}

/* The popups hanging off the header and the search box. */
function panel(t) {
  return {
    position: 'absolute', top: 'calc(100% + 8px)', zIndex: '8', borderRadius: '16px', background: t.panel,
    backdropFilter: 'blur(24px) saturate(160%)', borderWidth: '1px', borderStyle: 'solid', borderColor: t.line,
    boxShadow: `${t.popShadow}, inset 0 1px 0 ${t.shine}`,
  };
}

const label = t => ({ fontSize: '11px', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.1em', color: t.faint });

/* A lucide icon through Obsidian's setIcon, in a box of its own: React never
   draws inside it. `box` is the box, `svg` the glyph (they differ in places,
   as they did). */
function Ico({ name, box, svg, className, css, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const n = ref.current;
    if (!n) return;
    while (n.firstChild) n.removeChild(n.firstChild);
    try { setIcon(n, name); } catch (e) { /* preview harness: no lucide */ }
  }, [name]);
  const b = box || 18, s = svg || b;
  return (
    <Box as="span" ref={ref} className={'vs-icon' + (className ? ' ' + className : '')} display="inline-flex" w={px(b)} h={px(b)}
      alignItems="center" justifyContent="center" flex="none" css={Object.assign({ '& svg': { width: px(s), height: px(s), display: 'block' } }, css || {})} {...rest} />
  );
}

/* The glass icon button (vs-iconbtn): 34 wide, 28 when small, as tall as its icon. */
function IconBtn({ icon, sm, on, busy, text, className, ...rest }) {
  const { t } = useV();
  const css = Object.assign(btn(t, on ? '0 8px 0 6px' : '0'), {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    width: on ? 'auto' : sm ? '28px' : '34px', borderRadius: sm ? '8px' : '10px', gap: on ? '2px' : undefined,
    transition: t.reduced ? 'none' : 'background 140ms ease, color 140ms ease, border-color 140ms ease',
    background: on ? t.glass3 : t.mobile ? t.mobileFill : t.glass,
    backdropFilter: t.mobile ? 'none' : `blur(${t.blur}) saturate(160%)`,
    borderWidth: '1px', borderStyle: 'solid', borderColor: t.line, boxShadow: `inset 0 1px 0 ${t.shine}`,
    color: on ? t.ink : 'inherit',
    _hover: { background: on ? t.glass3 : t.glass2, color: t.ink, borderColor: t.line2 },
  });
  return (
    <Box as="button" type="button" className={'vs-iconbtn' + (sm ? ' vs-iconbtn-sm' : '') + (on ? ' is-on' : '') + (busy ? ' is-busy' : '') + (className ? ' ' + className : '')} css={css} {...rest}>
      <Ico name={icon} svg={sm ? 15 : 18} css={busy ? { animation: 'vs-spin 1s linear infinite' } : null} />
      {text ? <Box as="span" className="vs-btn-label" fontSize="13px" fontWeight="500" css={{ padding: '0 4px 0 2px' }}>{text}</Box> : null}
    </Box>
  );
}

const Spacer = () => <Box as="span" className="vs-spacer" flex="1 1 auto" />;

function Empty({ children, sub }) {
  const { t } = useV();
  return <Box className={'vs-empty' + (sub ? ' vs-empty-sub' : '')} css={{ padding: sub ? '0 6px 12px' : '12px 6px' }} color={t.faint} fontSize={sub ? '12.5px' : '13.5px'}>{children}</Box>;
}

function CardFoot({ children }) {
  const { t } = useV();
  return <Box className="vs-card-foot" css={{ padding: '2px 4px 0' }} fontSize="12px" color={t.faint}>{children}</Box>;
}

/* ---- the page ------------------------------------------------------------ */

export function App({ ui }) {
  const st = ui.state;
  const t = tonesFor(ui);
  const cls = 'vs-app' + (st.plain ? ' is-plain' : '') + (st.editing ? ' is-editing' : '') + (st.dark ? ' dark' : ' light');
  const layer = i => {
    const l = st.bgLayers[i] || {};
    return { backgroundImage: l.image || '', backgroundColor: l.color || '', filter: l.filter || '', WebkitFilter: l.filter || '' };
  };
  return (
    <Ctx.Provider value={{ ui, t, st, s: ui.settings() }}>
      <Box className={cls} position="relative" h="100%" overflow="hidden" css={{ background: t.ground, WebkitFontSmoothing: 'antialiased' }} color={t.ink} fontFamily={FONT}
        fontSize="15px" lineHeight="1.35">
        {[0, 1].map(i => (
          <Box key={i} className={'vs-bg' + (st.bgFront === i ? ' is-front' : '')} position="absolute" top="-2%" left="-2%" w="104%" h="104%"
            css={{ backgroundSize: 'cover', backgroundPosition: '50% 50%', backgroundRepeat: 'no-repeat' }} opacity={st.bgFront === i ? '1' : '0'} display={t.plain ? 'none' : 'block'}
            transition={t.reduced ? 'none' : 'opacity 900ms ease'} willChange="opacity" style={layer(i)} />
        ))}
        <Box as="canvas" className="vs-fx" ref={ui.setCanvas} position="absolute" top="0" left="0" pointerEvents="none" />
        <Box className="vs-veil" position="absolute" top="0" left="0" right="0" bottom="0" pointerEvents="none" display={t.plain ? 'none' : 'block'}
          style={{ background: `linear-gradient(180deg, rgba(5, 8, 14, ${st.dimTop}) 0%, rgba(5, 8, 14, ${st.dimBot}) 100%)` }} />
        <Box className="vs-scroll" position="absolute" top="0" left="0" right="0" bottom="0" overflowY="auto" overflowX="hidden" css={{ WebkitOverflowScrolling: 'touch' }}>
          <Page />
        </Box>
      </Box>
    </Ctx.Provider>
  );
}

function Page() {
  const { ui, t, st, s } = useV();
  const enter = st.enter ? {
    '&.is-enter > *': { animation: 'vs-up 560ms cubic-bezier(0.2, 0.7, 0.2, 1) both' },
    '&.is-enter > :nth-child(2)': { animationDelay: '60ms' },
    '&.is-enter > :nth-child(3)': { animationDelay: '120ms' },
    '&.is-enter > :nth-child(4)': { animationDelay: '180ms' },
    '&.is-enter > :nth-child(5)': { animationDelay: '240ms' },
  } : {};
  return (
    <Flex className={'vs-page' + (st.enter ? ' is-enter' : '')} position="relative" maxW="1080px" direction="column" gap={t.narrow ? '18px' : '22px'}
      css={Object.assign({ margin: '0 auto', padding: t.narrow ? '28px 16px 32px' : '44px 28px 40px' }, enter)}>
      <Header />
      <Search />
      {s.showCapture !== false ? <Capture /> : null}
      <Tiles />
      <Cols />
      <Foot />
    </Flex>
  );
}

/* ---- header: greeting, clock, date, weather ------------------------------ */

function Header() {
  const { ui, t, s } = useV();
  const now = new Date();
  const name = (s.name || '').trim();
  const vault = ui.vaultName();
  return (
    <Flex as="header" className="vs-head" direction={t.narrow ? 'column' : 'row'} align={t.narrow ? 'flex-start' : 'flex-end'} justify="space-between"
      gap={t.narrow ? '6px' : '16px'} css={{ padding: '0 4px' }}>
      <Box className="vs-head-text" position="relative">
        <Box as="h1" className="vs-greet" css={{ margin: '0' }} fontSize={t.narrow ? '28px' : '34px'} fontWeight="600" letterSpacing="-0.02em" lineHeight="1.1"
          color={t.ink} textShadow={t.textShadow}>{D.greeting(now.getHours()) + (name ? ', ' + name : '')}</Box>
        {vault ? <Box className="vs-vault" css={{ margin: '7px 0 0' }} fontSize="14px" color={t.dim}>{vault}</Box> : null}
      </Box>
      <Flex className="vs-head-right" position="relative" direction={t.narrow ? 'row' : 'column'} align={t.narrow ? 'center' : 'flex-end'} gap={t.narrow ? '6px 12px' : '6px'}
        {...(t.narrow ? { order: '-1', flexWrap: 'wrap', justify: 'space-between', w: '100%' } : {})}>
        <Flex className="vs-head-time" position="relative" direction="column" align={t.narrow ? 'flex-start' : 'flex-end'}
          {...(t.narrow ? { flex: '0 1 auto', minW: '0', maxW: '100%' } : {})}>
          <Box className="vs-clock" fontSize={t.narrow ? '30px' : '44px'} fontWeight="300" letterSpacing="-0.02em" lineHeight="1" fontVariantNumeric={NUM}
            color={t.ink} textShadow={t.textShadow} css={{ padding: '0 0 2px' }}>{D.fmtTime(now, s.clock24 !== false)}</Box>
          <DateButton now={now} />
          {ui.state.calOpen ? <Calendar /> : null}
        </Flex>
        <WeatherChip />
        {ui.state.wxOpen ? <Forecast /> : null}
      </Flex>
    </Flex>
  );
}

function DateButton({ now }) {
  const { ui, t, st } = useV();
  const css = Object.assign(btn(t, '2px 6px', t.narrow ? '4px 0 0 -6px' : '4px -6px 0 0'), {
    display: 'inline-flex', alignItems: 'center', gap: '6px', borderRadius: '6px',
    _hover: { background: t.glass, color: t.ink },
  }, t.narrow ? Object.assign({ maxWidth: '100%' }, ELLIPSIS) : {});
  return (
    <Box as="button" type="button" ref={n => { ui.refs.sub = n; }} className="vs-sub" title="Calendar" aria-haspopup="dialog"
      aria-expanded={st.calOpen ? 'true' : 'false'} onClick={() => ui.toggleCalendar()} css={css}>{D.fmtDate(now)}</Box>
  );
}

function Calendar() {
  const { ui, t, st } = useV();
  const month = st.calMonth || D.todayISO();
  const today = D.todayISO();
  const weekStart = RA.weekStart(RA.getRhythmApi(ui.app));
  const marks = ui.calendarMarks(CAL.monthKey(month));
  const dot = (kind, on) => (
    <Box as="i" className={'vs-dot vs-dot-' + kind} display="inline-block" w="4px" h="4px" borderRadius="50%"
      css={{ background: on ? t.ground : kind === 'event' ? '#ffb86b' : t.accent }} />
  );
  const days = [];
  for (const row of CAL.monthGrid(month, weekStart, today)) {
    for (const d of row) {
      const has = marks.journal.has(d.iso);
      const action = ui.dayTapAction(d.iso, today, has);
      const ev = marks.events.get(d.iso);
      const cls = ['vs-cal-day', d.inMonth ? '' : 'is-out', d.isToday ? 'is-today' : '', has ? 'has-note' : '', ev ? 'has-event' : ''].filter(Boolean).join(' ');
      const hint = has ? ' · journal' : action === 'none' ? ' · no journal note for this day' : '';
      const title = d.iso + (ev ? ' · ' + ev.join(', ') : '') + hint;
      const css = Object.assign(btn(t), {
        position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '38px', borderRadius: '10px',
        fontSize: '13.5px', fontVariantNumeric: NUM, color: d.isToday ? t.ground : d.inMonth ? t.ink : t.faint,
        background: d.isToday ? t.ink : 'transparent', fontWeight: d.isToday ? '600' : 'inherit',
        _hover: { background: d.isToday ? t.ink : t.glass2 },
      });
      days.push(
        <Box as="button" type="button" key={d.iso} className={cls} data-iso={d.iso} title={title} aria-label={title} onClick={() => ui.openDay(d.iso, has)} css={css}>
          {String(d.day)}
          <Box as="span" className="vs-cal-dots" position="absolute" bottom="4px" display="flex" gap="3px" h="4px">
            {has ? dot('note', d.isToday) : null}
            {ev ? dot('event', d.isToday) : null}
          </Box>
        </Box>
      );
    }
  }
  const navCss = Object.assign(btn(t, '4px'), { flex: '1 1 auto', textAlign: 'center', fontSize: '14px', fontWeight: '600', borderRadius: '8px', _hover: { background: t.glass2 } });
  const key = kind => <Box as="span" className="vs-cal-key" display="inline-flex" alignItems="center" gap="5px">{dot(kind, false)}{kind === 'note' ? 'journal' : 'event'}</Box>;
  return (
    <Box ref={n => { ui.refs.cal = n; }} className="vs-cal" role="dialog" aria-label="Calendar"
      css={Object.assign(panel(t), { padding: '10px' }, t.narrow ? { width: 'min(320px, calc(100vw - 32px))', left: '0', right: 'auto' } : { width: '320px', right: '0' })}>
      <Flex className="vs-cal-head" align="center" gap="4px" css={{ padding: '2px 2px 8px' }}>
        <IconBtn sm icon="chevron-left" title="Previous month" data-nav="prev" onClick={() => ui.shiftCalendar(-1)} />
        <Box as="button" type="button" className="vs-cal-title" title="Back to this month" data-nav="title" onClick={() => ui.shiftCalendar(0)} css={navCss}>
          <Box as="span" className="vs-btn-label">{CAL.monthLabel(month)}</Box>
        </Box>
        <IconBtn sm icon="chevron-right" title="Next month" data-nav="next" onClick={() => ui.shiftCalendar(1)} />
      </Flex>
      <Grid className="vs-cal-grid" gridTemplateColumns="repeat(7, 1fr)" gap="2px">
        {CAL.weekdayRow(weekStart).map((d, i) => (
          <Box key={'dow' + i} className="vs-cal-dow" css={{ padding: '4px 0 6px' }} textAlign="center" fontSize="11px" fontWeight="600" textTransform="uppercase"
            letterSpacing="0.06em" color={t.faint}>{d}</Box>
        ))}
        {days}
      </Grid>
      <Flex className="vs-cal-foot" align="center" gap="10px" css={{ padding: '8px 4px 2px' }} fontSize="11px" color={t.faint}>
        {key('note')}{key('event')}
        <Spacer />
        {t.narrow ? null : <Box as="span" className="vs-cal-hint" css={ELLIPSIS}>Tap a day to open its journal note</Box>}
      </Flex>
    </Box>
  );
}

function WeatherChip() {
  const { ui, t, st, s } = useV();
  const w = ui.currentWeather();
  if (s.showWeather === false || !w) return null;
  let iconName = 'cloud', main = '', sub = null, title = 'The week ahead';
  if (w.error) main = w.error;
  else {
    const view = W.forecastView(w, Date.now());
    const place = ui.weatherPlace();
    const bits = [];
    if (view.hi !== null && view.lo !== null) bits.push(`H ${view.hi}° L ${view.lo}°`);
    if (!view.stale && view.rain !== null && view.rain >= 20) bits.push(`${view.rain}% rain`);
    if (place && place.label) bits.push(place.label.split(',')[0]);
    sub = bits.join(' · ');
    if (view.stale) {
      main = 'Weather out of date';
      title = 'This forecast is from an earlier day · click for the week';
    } else {
      iconName = w.icon;
      main = `${w.temp}° ${w.label}`;
      title = (w.feels !== null ? `Feels like ${w.feels}°` : '') + (w.wind !== null ? ` · wind ${w.wind} km/h` : '') + (view.tomorrow ? ` · tomorrow ${String(view.tomorrow.label).toLowerCase()}, H ${view.tomorrow.hi}° L ${view.tomorrow.lo}°` : '') + ' · click for the week';
    }
  }
  const css = Object.assign(btn(t, '4px 8px', t.narrow ? '0 0 0 auto' : '0 -8px 0 0'), {
    display: 'inline-flex', alignItems: 'center', gap: '8px', borderRadius: '10px', color: t.dim, textAlign: 'right', minWidth: '0',
    _hover: { background: t.glass, color: t.ink },
  }, t.narrow ? { maxWidth: '100%' } : {});
  const line = { maxWidth: '100%' };
  return (
    <Box as="button" type="button" ref={n => { ui.refs.weather = n; }} className={'vs-weather' + (st.weatherBusy ? ' is-busy' : '')} title={title}
      aria-haspopup="dialog" aria-expanded={st.wxOpen ? 'true' : 'false'} onClick={() => ui.toggleWeather()} css={css}>
      <Ico name={iconName} svg={22} order="2" opacity={st.weatherBusy ? '0.5' : undefined} />
      {sub === null
        ? <Box as="span" className="vs-weather-main" fontSize="14px" fontWeight="500" color={t.ink} css={Object.assign({}, line, ELLIPSIS)}>{main}</Box>
        : (
          <Box as="span" className="vs-weather-body" display="flex" flexDirection="column" alignItems="flex-end" minW="0" lineHeight="1.2">
            <Box as="span" className="vs-weather-main" fontSize="14px" fontWeight="500" color={t.ink} css={Object.assign({}, line, ELLIPSIS)}>{main}</Box>
            <Box as="span" className="vs-weather-sub" fontSize="11.5px" color={t.faint} css={Object.assign({}, line, ELLIPSIS)}>{sub}</Box>
          </Box>
        )}
    </Box>
  );
}

function Forecast() {
  const { ui, t, st, s } = useV();
  const w = ui.currentWeather();
  const geo = ui.weatherPlace();
  const u = '°';
  const head = (
    <Flex className="vs-wx-head" align="center" gap="6px" css={{ padding: '0 2px 6px' }}>
      <Box className="vs-wx-place" minW="0" fontSize="12px" fontWeight="600" textTransform="uppercase" letterSpacing="0.08em" color={t.faint} css={ELLIPSIS}
        title={geo && geo.label ? geo.label : ''}>{geo && geo.label ? geo.label : (s.weatherLocation || 'Weather')}</Box>
      <Spacer />
      <IconBtn sm busy={st.weatherBusy} icon="refresh-cw" title="Refresh" aria-label="Refresh the forecast" data-nav="refresh" onClick={() => ui.loadWeather(true)} />
    </Flex>
  );
  const box = Object.assign(panel(t), { padding: '12px 12px 10px', color: t.ink, textAlign: 'left' },
    t.narrow ? { left: '0', right: '0', width: 'auto', maxWidth: 'none' } : { right: '0', width: '440px', maxWidth: 'calc(100vw - 32px)' });
  let body;
  if (!w || w.error) body = <Empty>{w && w.error ? w.error : (st.weatherBusy ? 'Reading the forecast…' : 'No forecast yet.')}</Empty>;
  else {
    /* a forecast fetched on an earlier day (in the place's own clock) says
       nothing about now, so only the week below is drawn from it */
    const view = W.forecastView(w, Date.now());
    const nowBits = [];
    if (!view.stale && w.feels !== null && w.feels !== undefined) nowBits.push(`Feels like ${w.feels}${u}`);
    if (!view.stale && w.wind !== null && w.wind !== undefined) nowBits.push(`Wind ${w.wind} km/h`);
    const days = Array.isArray(w.days) ? w.days : [];
    /* the place's today, not the device's */
    const today = view.today;
    const his = days.map(d => d.hi).filter(v => v !== null), los = days.map(d => d.lo).filter(v => v !== null);
    const min = Math.min(...los), max = Math.max(...his), span = Math.max(1, max - min);
    const updLabel = w.at ? W.updatedLabel(w.at, D.todayISO(), s.clock24 !== false) : '';
    const bit = (ico, text, title) => (text ? (
      <Box as="span" key={ico} className="vs-wx-bit" display="inline-flex" alignItems="center" gap="4px" whiteSpace="nowrap" title={title}>
        <Ico name={ico} box={13} /><span>{text}</span>
      </Box>
    ) : null);
    const moreCss = Object.assign(btn(t, '3px 8px'), { display: 'inline-flex', alignItems: 'center', gap: '5px', borderRadius: '8px', fontSize: '12px', color: t.dim, _hover: { background: t.glass2, color: t.ink } });
    body = (
      <>
        <Flex className="vs-wx-now" align="center" gap="12px" css={{ padding: '4px 4px 12px', borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: t.line }}>
          <Ico name={view.stale ? 'cloud' : w.icon} box={34} className="vs-wx-now-icon" color={t.ink} />
          <Box className="vs-wx-now-temp" fontSize="36px" fontWeight="300" lineHeight="1" letterSpacing="-0.02em" fontVariantNumeric={NUM}>{view.stale ? '–' : `${w.temp}${u}`}</Box>
          <Box className="vs-wx-now-text" minW="0">
            <Box className="vs-wx-now-label" fontSize="15px" fontWeight="500">{view.stale ? 'Out of date' : w.label}</Box>
            <Box className="vs-wx-now-sub" fontSize="12px" color={t.dim}>{nowBits.join(' · ')}</Box>
          </Box>
        </Flex>
        {!days.length ? <Empty>{st.weatherBusy ? 'Reading the week…' : 'Refresh to load the week.'}</Empty> : null}
        <Flex className="vs-wx-days" direction="column" css={{ padding: '4px 0 0' }}>
          {days.map((d, i) => (
            <Box key={d.date} className={'vs-wx-day' + (d.date === today ? ' is-today' : '')}
              css={{ padding: '7px 4px', borderBottomWidth: i === days.length - 1 ? '0' : '1px', borderBottomStyle: 'solid', borderBottomColor: 'rgba(255, 255, 255, 0.06)' }}>
              <Flex className="vs-wx-top" align="center" gap="8px" justify={t.narrow ? 'space-between' : undefined}>
                <Box className="vs-wx-name" flex="none" w="74px" fontSize="14px" fontWeight="500" color={d.date === today ? t.accent : undefined} title={W.longDate(d.date)}>{W.dayName(d.date, today)}</Box>
                <Box as="span" className="vs-wx-icon" flex="none" display="inline-flex" color={t.dim} title={d.label}><Ico name={d.icon} /></Box>
                {t.narrow ? null : <Box as="span" className="vs-wx-label" flex="1 1 auto" minW="0" fontSize="12px" color={t.faint} css={ELLIPSIS}>{d.label}</Box>}
                <Box as="span" className="vs-wx-lo" flex="none" w="30px" fontSize="13.5px" fontVariantNumeric={NUM} textAlign="right" color={t.dim}>{d.lo === null ? '–' : `${d.lo}${u}`}</Box>
                {/* the day's range on the week's scale, so a warm day looks warm */}
                <Box as="span" className="vs-wx-bar" position="relative" flex={t.narrow ? '1 1 auto' : 'none'} w="64px" h="5px" borderRadius="3px" css={{ background: 'rgba(255, 255, 255, 0.1)' }}>
                  {d.lo !== null && d.hi !== null && isFinite(span) ? (
                    <Box as="span" className="vs-wx-bar-fill" position="absolute" top="0" bottom="0" borderRadius="3px" css={{ background: 'linear-gradient(90deg, #7cc4ff, #ffcf6b)' }}
                      style={{ left: (((d.lo - min) / span) * 100).toFixed(1) + '%', width: Math.max(4, ((d.hi - d.lo) / span) * 100).toFixed(1) + '%' }} />
                  ) : null}
                </Box>
                <Box as="span" className="vs-wx-hi" flex="none" w="30px" fontSize="13.5px" fontVariantNumeric={NUM} textAlign="left" fontWeight="500">{d.hi === null ? '–' : `${d.hi}${u}`}</Box>
              </Flex>
              <Flex className="vs-wx-sub" wrap="wrap" gap="4px 10px" css={{ padding: t.narrow ? '4px 0 0 0' : '4px 0 0 82px' }} fontSize="11.5px" color={t.faint} fontVariantNumeric={NUM}>
                {bit('droplets', d.rain === null ? '' : `${d.rain}%` + (d.rainMm ? ` · ${d.rainMm} mm` : ''), 'Chance of rain · expected rainfall')}
                {bit('wind', d.wind === null ? '' : `${d.wind} km/h${d.windDir ? ' ' + d.windDir : ''}`, 'Strongest wind · direction it comes from')}
                {bit('sunrise', d.sunrise, 'Sunrise')}
                {bit('sunset', d.sunset, 'Sunset')}
              </Flex>
            </Box>
          ))}
        </Flex>
        <Flex className="vs-wx-foot" align="center" gap="8px" css={{ padding: '8px 4px 0', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: t.line }} fontSize="11.5px" color={t.faint}>
          <Box as="span" className="vs-wx-src">{'Open-Meteo' + (updLabel ? ` · ${updLabel}` : '')}</Box>
          <Spacer />
          {geo && isFinite(geo.lat) && isFinite(geo.lon) ? (
            <Box as="button" type="button" className="vs-wx-more" title="The full forecast for this spot, from the Norwegian Meteorological Institute" data-nav="more" onClick={() => ui.openMoreWeather()} css={moreCss}>
              <Ico name="external-link" box={13} /><Box as="span" className="vs-btn-label">More on yr.no</Box>
            </Box>
          ) : null}
        </Flex>
      </>
    );
  }
  return (
    <Box ref={n => { ui.refs.wx = n; }} className="vs-wx" role="dialog" aria-label="Weather this week" css={box}>
      {head}
      {body}
    </Box>
  );
}

/* ---- search -------------------------------------------------------------- */

/* A text field with every trace of Obsidian's own input look taken off. */
function inputCss(t, size, spacing) {
  const base = {
    flex: '1 1 auto', minWidth: '0', height: '100%', padding: '0', margin: '0', background: 'transparent', borderWidth: '0', boxShadow: 'none', outline: 'none',
    color: t.ink, fontFamily: 'inherit', fontWeight: 'inherit', fontStyle: 'inherit', lineHeight: 'inherit', fontSize: size, letterSpacing: spacing || 'normal',
  };
  return Object.assign({}, base, { '&:hover, &:focus, &:active, &:focus-visible': base, '&::placeholder': { color: t.faint } });
}

function Search() {
  const { ui, t, st } = useV();
  const has = !!st.query.trim();
  const clearCss = Object.assign(btn(t), { display: 'inline-flex', width: '28px', borderRadius: '8px', alignItems: 'center', justifyContent: 'center', _hover: { background: t.glass2, color: t.ink } });
  return (
    <Box ref={n => { ui.refs.searchWrap = n; }} className={'vs-search-wrap' + (has ? ' has-query' : '')} position="relative" zIndex="6">
      <Flex className="vs-search" css={Object.assign(glass(t), {
        display: 'flex', alignItems: 'center', gap: '12px', height: t.narrow ? '52px' : '58px', padding: t.narrow ? '0 14px' : '0 18px', borderRadius: '16px',
        transition: 'border-color 160ms ease, background 160ms ease', _focusWithin: { borderColor: t.line2, background: t.glass2 },
      })}>
        <Ico name="search" svg={20} className="vs-search-icon" color={t.dim} />
        <Box as="input" ref={n => { ui.refs.searchInput = n; }} className="vs-search-input" type="text" placeholder="Search your vault" spellCheck="false" autoComplete="off"
          aria-label="Search the vault" value={st.query} onChange={e => ui.setQuery(e.target.value)} onKeyDown={e => ui.onSearchKey(e)}
          onFocus={() => { if (st.query) ui.showResults(true); }} css={inputCss(t, '17px', '-0.005em')} />
        {has ? (
          <Box as="button" type="button" className="vs-search-clear" aria-label="Clear" css={clearCss}
            onClick={e => { e.preventDefault(); ui.setQuery(''); if (ui.refs.searchInput) ui.refs.searchInput.focus(); }}>
            <Ico name="x" />
          </Box>
        ) : null}
      </Flex>
      {st.resultsOpen && has ? <Results /> : null}
    </Box>
  );
}

function Highlight({ text, matches }) {
  const out = [];
  let i = 0;
  for (const [a, b] of matches || []) {
    if (a > i) out.push(text.slice(i, a));
    out.push(<span key={a} className="suggestion-highlight">{text.slice(a, b)}</span>);
    i = b;
  }
  if (i < text.length) out.push(text.slice(i));
  return out;
}

function Results() {
  const { ui, t, st } = useV();
  const rows = ui.allRows();
  const sectionLabel = text => <Box className="vs-results-label" css={{ padding: '8px 12px 4px' }} fontSize="11px" fontWeight="600" textTransform="uppercase" letterSpacing="0.09em" color={t.faint}>{text}</Box>;
  const rowCss = sel => Object.assign(btn(t, '9px 12px'), { display: 'flex', alignItems: 'center', gap: '12px', width: '100%', borderRadius: '10px', textAlign: 'left', color: t.ink, background: sel ? t.glass2 : 'transparent' });
  const bodyCss = { flex: '1 1 auto', minWidth: '0' };
  let i = 0;
  const out = [];
  out.push(<React.Fragment key="l1">{sectionLabel(st.results.length ? 'Notes and files' : 'No file names match')}</React.Fragment>);
  for (const r of st.results) {
    const idx = i++;
    out.push(
      <Box as="button" type="button" key={'f' + r.entry.path} className={'vs-result' + (st.sel === idx ? ' is-sel' : '')} css={rowCss(st.sel === idx)}
        onClick={e => { e.preventDefault(); ui.openRow(rows[idx], e); }} onMouseMove={() => ui.select(idx, false)}>
        <Ico name={S.fileIcon(r.entry.extension)} color={t.dim} />
        <Box className="vs-result-body" css={bodyCss}>
          <Box className="vs-result-name" fontSize="15px" css={Object.assign({ '& .suggestion-highlight': { color: t.accent, fontWeight: '600' } }, ELLIPSIS)}>
            {r.field === 'name' && r.matches ? <Highlight text={r.entry.basename} matches={r.matches} /> : r.entry.basename}
            {r.field === 'alias' ? <Box as="span" className="vs-result-alias" color={t.faint} fontSize="12px">{' · alias'}</Box> : null}
          </Box>
        </Box>
        {t.narrow ? null : (
          <Box className="vs-result-path" flex="0 1 auto" maxW="42%" fontSize="12px" color={t.faint} display="flex" alignItems="center" gap="6px" css={ELLIPSIS}>
            {r.entry.folder || '/'}
            {r.entry.extension !== 'md' ? <Box as="span" className="vs-result-ext" css={{ padding: '1px 6px', background: t.glass2 }} borderRadius="6px" fontSize="10px" textTransform="uppercase" letterSpacing="0.06em">{r.entry.extension}</Box> : null}
          </Box>
        )}
      </Box>
    );
  }
  if (st.content.length) {
    out.push(<React.Fragment key="l2">{sectionLabel('In the text')}</React.Fragment>);
    for (const c of st.content) {
      const idx = i++;
      out.push(
        <Box as="button" type="button" key={'c' + c.path} className={'vs-result vs-result-content' + (st.sel === idx ? ' is-sel' : '')} css={rowCss(st.sel === idx)}
          onClick={e => { e.preventDefault(); ui.openRow(rows[idx], e); }} onMouseMove={() => ui.select(idx, false)}>
          <Ico name="file-text" color={t.dim} />
          <Box className="vs-result-body" css={bodyCss}>
            <Box className="vs-result-name" fontSize="15px" css={ELLIPSIS}>{c.basename}</Box>
            {c.excerpt ? <Box className="vs-result-excerpt" css={{ margin: '2px 0 0' }} fontSize="12.5px" lineHeight="1.35" color={t.dim} wordBreak="break-word" overflowWrap="anywhere">{c.excerpt.length > 140 ? c.excerpt.slice(0, 140) + '…' : c.excerpt}</Box> : null}
          </Box>
        </Box>
      );
    }
  }
  const idx = i++;
  out.push(
    <Box as="button" type="button" key="all" className={'vs-result vs-result-all' + (st.sel === idx ? ' is-sel' : '')} css={rowCss(st.sel === idx)}
      onClick={e => { e.preventDefault(); ui.openRow(rows[idx], e); }} onMouseMove={() => ui.select(idx, false)}>
      <Ico name="search" color={t.dim} />
      <Box className="vs-result-body" css={bodyCss}>{`Search everything for “${st.query.trim()}”`}</Box>
      <Box as="kbd" className="vs-kbd" fontFamily="inherit" fontWeight="inherit" lineHeight="inherit" fontSize="11px" color={t.faint} borderRadius="6px"
        css={{ padding: '2px 6px', background: 'transparent', borderWidth: '1px', borderStyle: 'solid', borderColor: t.line }}>⇧↩</Box>
    </Box>
  );
  return (
    <Box ref={n => { ui.refs.results = n; }} className="vs-results"
      css={Object.assign(panel(t), { top: 'calc(100% + 8px)', left: '0', right: '0', zIndex: '7', maxHeight: t.narrow ? '50vh' : 'min(60vh, 520px)', overflowY: 'auto', padding: '6px' },
        t.plain ? { boxShadow: t.resultsShadow } : {})}>
      {out}
    </Box>
  );
}

/* ---- quick capture ------------------------------------------------------- */

function Capture() {
  const { ui, t, st } = useV();
  const input = useRef(null);
  const sendCss = Object.assign(btn(t), { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', borderRadius: '8px', color: t.dim, _hover: { background: t.glass2, color: t.ink } });
  return (
    <Flex className="vs-capture" css={{
      display: 'flex', alignItems: 'center', gap: '10px', height: '44px', margin: '-8px 0 0', padding: '0 12px 0 16px', borderRadius: '12px', background: t.glass,
      borderWidth: '1px', borderStyle: st.editing ? 'dashed' : 'solid', borderColor: t.line, backdropFilter: `blur(${t.blur})`, _focusWithin: { borderColor: t.line2 },
    }}>
      <Ico name="pen-line" className="vs-capture-icon" color={t.faint} />
      <Box as="input" ref={input} className="vs-capture-input" type="text" placeholder="Jot something into today's journal…" aria-label="Capture a line into today's journal"
        autoComplete="off" css={inputCss(t, '16px')} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ui.capture(input.current); } }} />
      <Box as="button" type="button" className="vs-capture-send" aria-label="Save to journal" css={sendCss} onClick={e => { e.preventDefault(); ui.capture(input.current); }}>
        <Ico name="send" />
      </Box>
      {st.editing ? <IconBtn sm icon="eye-off" className="vs-hide" title="Hide quick capture" aria-label="Hide quick capture" onClick={() => ui.setFlag('showCapture', false)} /> : null}
    </Flex>
  );
}

/* ---- tiles --------------------------------------------------------------- */

function Tiles() {
  const { ui, t, st, s } = useV();
  const tiles = T.resolveTiles(s);
  const hiddenGroups = new Set(s.hiddenGroups || []);
  const collapsed = s.collapsed || [];
  /* While a tile is being dragged the groups are drawn from the arrangement
     it is previewing; otherwise from the saved list. */
  const groups = st.tileLayout
    ? st.tileLayout.map(g => ({ group: g.group, items: g.indices.map(i => ({ t: tiles[i], i })).filter(x => x.t) }))
    : T.groupTiles(tiles).map(g => ({ group: g.group, items: g.tiles.map(x => ({ t: x, i: tiles.indexOf(x) })) }));
  const shown = groups.filter(g => st.editing || !hiddenGroups.has(g.group));
  const groupCss = Object.assign(btn(t, '2px 6px 2px 2px'), {
    display: 'inline-flex', alignItems: 'center', gap: '4px', alignSelf: 'flex-start', borderRadius: '6px', fontSize: '12.5px', fontWeight: '500', color: t.dim,
    _hover: { color: t.ink, background: t.glass },
  });
  return (
    <Flex as="section" ref={n => { ui.refs.tiles = n; }} className="vs-section" direction="column" gap="12px">
      <Flex className="vs-section-head" align="center" gap="8px" css={{ padding: '0 4px' }}>
        <Box as="span" className="vs-label" css={label(t)}>Quick access</Box>
        <Spacer />
        <IconBtn icon="plus" title="Add a tile" onClick={() => ui.addTile()} />
        <IconBtn icon={st.editing ? 'check' : 'pencil'} on={st.editing} text={st.editing ? 'Done' : null}
          title={st.editing ? 'Done editing' : 'Edit the page: rearrange tiles, hide widgets'} onClick={() => ui.setEditing(!st.editing)} />
      </Flex>
      {st.editing ? <HiddenStrip /> : null}
      {!shown.length ? <Empty>No tiles yet — add one with the plus.</Empty> : shown.map(g => {
        const isHidden = hiddenGroups.has(g.group);
        const isCollapsed = collapsed.includes(g.group);
        return (
          <Flex key={g.group} className={'vs-group' + (isCollapsed ? ' is-collapsed' : '') + (isHidden ? ' is-off' : '')} data-group={g.group} direction="column" gap="10px">
            <Flex className="vs-group-row" align="center" gap="6px">
              <Box as="button" type="button" className="vs-group-label" aria-expanded={isCollapsed ? 'false' : 'true'} css={groupCss} onClick={() => ui.toggleGroup(g.group)}>
                <Ico name="chevron-down" svg={14} color={t.faint} transition="transform 160ms ease" transform={isCollapsed ? 'rotate(-90deg)' : undefined} />
                <Box as="span" className="vs-btn-label">{g.group + (isHidden ? ' · hidden' : '')}</Box>
              </Box>
              {st.editing ? <IconBtn sm icon={isHidden ? 'eye' : 'eye-off'} className="vs-hide" title={(isHidden ? 'Show ' : 'Hide ') + g.group + ' tiles'} onClick={() => ui.setGroupHidden(g.group, !isHidden)} /> : null}
            </Flex>
            <Grid className="vs-grid" data-group={g.group} display={isCollapsed ? 'none' : 'grid'} opacity={isHidden ? '0.35' : undefined}
              gridTemplateColumns={t.narrow ? 'repeat(auto-fill, minmax(140px, 1fr))' : 'repeat(auto-fill, minmax(168px, 1fr))'} gap={t.narrow ? '8px' : '10px'}>
              {g.items.map(x => <Tile key={x.i} tile={x.t} index={x.i} />)}
            </Grid>
          </Flex>
        );
      })}
    </Flex>
  );
}

function Tile({ tile, index }) {
  const { ui, t, st } = useV();
  const dragging = st.tileDrag === index;
  const css = Object.assign(btn(t, t.narrow ? '12px' : '14px 16px 14px 14px'), glass(t), t.mobile ? { backdropFilter: 'none', background: t.mobileFill } : {}, {
    position: 'relative', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: t.narrow ? '12px' : '14px', minHeight: t.narrow ? '58px' : '66px',
    borderRadius: '16px', color: t.ink, textAlign: 'left',
    transition: t.reduced || dragging ? 'none' : 'transform 160ms ease, background 160ms ease, border-color 160ms ease',
    _hover: { transform: 'translateY(-2px)', background: t.glass2, borderColor: t.line2 },
  }, st.editing ? { touchAction: 'pan-y', cursor: 'grab' } : {}, dragging ? {
    zIndex: '6', opacity: '0.92', transformOrigin: 'center', boxShadow: '0 18px 48px rgba(0, 0, 0, 0.5)', borderColor: t.line2, cursor: 'grabbing',
  } : {});
  const xCss = {
    position: 'absolute', top: '-7px', right: '-7px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px',
    borderRadius: '50%', background: 'rgba(0, 0, 0, 0.35)', color: t.ink, _hover: { background: t.redFill },
  };
  return (
    <Box as="button" type="button" className={'vs-tile is-' + tile.kind + (dragging ? ' is-dragging' : '')} data-index={String(index)} aria-label={tile.label} css={css}
      onClick={e => { e.preventDefault(); ui.tileClick(tile, index, e); }}
      onPointerDown={st.editing ? e => ui.startTileDrag(e, index) : undefined}
      onContextMenu={e => { e.preventDefault(); ui.tileMenu(e.nativeEvent, tile, index); }}>
      <Box as="span" className="vs-tile-icon" display="inline-flex" flex="none" alignItems="center" justifyContent="center" w={t.narrow ? '32px' : '36px'} h={t.narrow ? '32px' : '36px'}
        borderRadius="10px" css={{ background: t.glass2 }} color={t.ink}>
        <Ico name={tile.icon} />
      </Box>
      <Box as="span" className="vs-tile-label" css={{
        flex: '1 1 auto', minWidth: '0', fontSize: '14px', fontWeight: '500', letterSpacing: '-0.005em', lineHeight: '1.25',
        whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: '2', overflow: 'hidden',
      }}>{tile.label}</Box>
      {st.editing ? (
        <Box as="span" className="vs-tile-x" role="button" aria-label={'Remove ' + tile.label} css={xCss}
          onClick={e => { e.stopPropagation(); e.preventDefault(); ui.removeTile(index); }}>
          <Ico name="x" svg={13} />
        </Box>
      ) : null}
    </Box>
  );
}

function HiddenStrip() {
  const { ui, t } = useV();
  const items = ui.hiddenItems();
  const chipCss = Object.assign(btn(t, '5px 10px 5px 8px'), {
    display: 'inline-flex', alignItems: 'center', gap: '6px', borderRadius: '999px', background: t.glass2,
    borderWidth: '1px', borderStyle: 'solid', borderColor: t.line, color: t.ink, fontSize: '12.5px',
    _hover: { background: t.glass3, borderColor: t.line2 },
  });
  return (
    <Flex className="vs-hidden-strip" wrap="wrap" align="center" gap="8px" css={{ padding: '10px 12px', background: t.glass, borderWidth: '1px', borderStyle: 'dashed', borderColor: t.line2 }}
      borderRadius="12px" fontSize="12.5px" color={t.dim}>
      <Box as="span" className="vs-hidden-label" color={t.faint}>{items.length ? 'Hidden' : 'Nothing hidden. Use the eye buttons to hide a widget or a row of tiles.'}</Box>
      {items.map(it => (
        <Box as="button" type="button" key={it.name} className="vs-chip" title={'Show ' + it.name} css={chipCss} onClick={e => { e.preventDefault(); it.restore(); }}>
          <Ico name="eye" svg={14} /><Box as="span" className="vs-btn-label">{it.name}</Box>
        </Box>
      ))}
    </Flex>
  );
}

/* ---- the cards ----------------------------------------------------------- */

const CARDS = { budget: BudgetCard, rhythm: RhythmCard, tasks: TasksCard, nudge: NudgeCard, gym: GymCard, recent: RecentCard, stats: StatsCard };

function Cols() {
  const { ui, t, st } = useV();
  const order = st.dragOrder || st.cols;
  if (!order.length) return null;
  return (
    <Grid ref={n => { ui.refs.cols = n; }} className="vs-cols" gridAutoFlow="dense" gap="14px" alignItems="start"
      gridTemplateColumns={t.narrow ? 'minmax(0, 1fr)' : t.mid ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))'}>
      {order.map(key => { const C = CARDS[key]; return C ? <C key={key} /> : null; })}
    </Grid>
  );
}

/* What a card's size takes away so it still reads (small cards only, and
   not in the one-column layout, where every card is full width). */
function useSize(key) {
  const { ui, t } = useV();
  const size = ui.widgetSize(key);
  return { size, small: size === 'small', compact: size === 'small' && !t.narrow };
}

function Card({ k, cls, children }) {
  const { ui, t, st } = useV();
  const size = ui.widgetSize(k);
  const dragging = st.dragKey === k;
  const span = t.narrow || size === 'wide' ? '1 / -1' : size === 'normal' ? (t.mid ? '1 / -1' : 'span 2') : 'span 1';
  return (
    <Flex as="section" className={'vs-card ' + cls + ' is-' + size + (dragging ? ' is-dragging' : '')} data-key={k} gridColumn={span} direction="column" gap="10px" minW="0"
      css={Object.assign(glass(t), { padding: t.narrow ? '14px 12px 12px' : '16px 16px 14px', borderRadius: '18px' },
        dragging ? { zIndex: '6', opacity: '0.92', boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)', borderColor: t.line2 } : {})}>
      {children}
    </Flex>
  );
}

function CardHead({ k, title, faint, children }) {
  const { ui, t, st } = useV();
  const { compact } = useSize(k);
  const name = ui.WIDGET_NAME[k];
  return (
    <Flex className="vs-card-head" align="center" gap="8px" css={{ padding: '0 4px' }}>
      <Box as="span" className="vs-label" css={label(t)}>{title}</Box>
      {faint && !compact ? (
        <Box as="span" className="vs-label vs-label-faint" css={Object.assign(label(t), { fontWeight: '500', letterSpacing: '0.04em', textTransform: 'none', opacity: t.faintLabelOpacity })}>{faint}</Box>
      ) : null}
      <Spacer />
      {st.editing ? (
        <>
          <IconBtn sm icon="grip-vertical" className="vs-grip vs-hide" title={'Drag to move ' + name} aria-label={'Drag to move ' + name}
            onPointerDown={e => ui.startDrag(e, k)} onClick={e => e.preventDefault()} />
          <IconBtn sm icon="ellipsis" className="vs-hide" title={'Edit ' + name} aria-label={'Edit ' + name} aria-haspopup="menu" onClick={e => { e.preventDefault(); ui.widgetMenu(e.nativeEvent, k); }} />
        </>
      ) : null}
      {children}
    </Flex>
  );
}

/* The rows the Rhythm, Tasks and Reminders cards share: a round tick, the
   name and why, and a when-pill. */
function rowCss(t) {
  return { display: 'flex', alignItems: 'center', gap: '12px', width: '100%', minWidth: '0', padding: '9px 8px', borderRadius: '12px', textAlign: 'left', color: t.ink, _hover: { background: t.glass2 } };
}
function tickCss(t, done) {
  return {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none', width: '24px', height: '24px', borderRadius: '50%',
    borderWidth: '1.5px', borderStyle: 'solid', borderColor: done ? t.ink : t.line2, background: done ? t.ink : 'transparent', color: t.ground,
    transition: 'background 140ms ease, border-color 140ms ease',
    _hover: done ? { borderColor: t.ink, background: t.ink } : { borderColor: t.ink, background: t.glass2 },
    '& svg': { width: '14px', height: '14px', strokeWidth: '3' },
  };
}

function RowName({ children, done }) {
  const { t } = useV();
  return <Box className="vs-row-name" fontSize="14px" css={ELLIPSIS} textDecoration={done ? 'line-through' : undefined} color={done ? t.dim : undefined}>{children}</Box>;
}
function RowSub({ k, children, late }) {
  const { t } = useV();
  const { compact } = useSize(k);
  if (compact) return null;
  return <Box className="vs-row-sub" fontSize="11.5px" color={late ? t.red : t.faint} css={ELLIPSIS}>{children}</Box>;
}
function When({ k, children, late }) {
  const { t } = useV();
  const { small } = useSize(k);
  const nudge = k === 'nudge';
  if (!nudge && (t.narrow || small)) return null;
  return (
    <Box as="span" className={'vs-rwhen' + (late ? ' is-late' : '')} flex="none" borderRadius="999px" fontSize="11px"
      css={{ padding: '3px 8px', background: late ? t.lateBg : t.glass2 }} color={late ? t.lateInk : t.dim}
      display={nudge ? 'inline-flex' : undefined} alignItems={nudge ? 'center' : undefined}>{children}</Box>
  );
}
function List({ children }) { return <Flex className="vs-list" direction="column">{children}</Flex>; }

function TasksCard() {
  const { ui, t, st } = useV();
  const tk = st.tasks;
  const today = D.todayISO();
  const rows = tk ? [...tk.overdue, ...tk.due].filter(x => !st.hidden.has(x.path + ':' + x.raw)) : [];
  const bodyCss = Object.assign(btn(t, '3px 6px'), { flex: '1 1 auto', minWidth: '0', display: 'block', textAlign: 'left', whiteSpace: 'normal', borderRadius: '8px', color: t.ink, _hover: { background: t.glass2 } });
  return (
    <Card k="tasks" cls="vs-tasks">
      <CardHead k="tasks" title="Tasks" faint={tk ? `${tk.overdue.length} overdue · ${tk.due.length} today` : null}>
        <IconBtn sm icon="external-link" title="Open Task Dashboard" onClick={() => ui.openTaskDashboard()} />
      </CardHead>
      <List>
        {!tk ? <Empty>Reading tasks…</Empty> : !rows.length ? <Empty>Nothing due today. Nothing overdue.</Empty> : rows.slice(0, 6).map(item => {
          const note = item.path.slice(item.path.lastIndexOf('/') + 1).replace(/\.md$/, '');
          const late = TK.daysOverdue(item.due, today);
          const isLate = item.due < today;
          return (
            <Box key={item.path + ':' + item.line + ':' + item.raw} className={'vs-rrow vs-task' + (isLate ? ' is-late' : '')} css={rowCss(t)}>
              <Box as="button" type="button" className="vs-rtick" aria-label={'Mark done: ' + item.text} css={Object.assign(btn(t), tickCss(t, false))} onClick={e => { e.preventDefault(); ui.tickTask(item); }} />
              <Box as="button" type="button" className="vs-row-body vs-task-body" css={bodyCss} onClick={e => { e.preventDefault(); ui.openTask(item, e); }}>
                <RowName>{item.text}</RowName>
                <RowSub k="tasks" late={isLate}>{note + ' · ' + (late > 0 ? `${late} day${late === 1 ? '' : 's'} overdue` : 'due today')}</RowSub>
              </Box>
            </Box>
          );
        })}
      </List>
      {tk && rows.length > 6 ? <CardFoot>{`+${rows.length - 6} more in Task Dashboard`}</CardFoot> : null}
    </Card>
  );
}

function NudgeCard() {
  const { ui, t, st } = useV();
  const n = st.nudge;
  const c = n && n.counts;
  const today = D.todayISO();
  const bodyCss = Object.assign(btn(t, '2px 6px', '-2px -6px'), { flex: '1 1 auto', minWidth: '0', display: 'block', textAlign: 'left', whiteSpace: 'normal', borderRadius: '8px', color: t.ink, _hover: { background: t.glass2 } });
  let list;
  if (!n) list = <Empty>Reading reminders…</Empty>;
  else if (n.error) list = <Empty>{n.error}</Empty>;
  else {
    const rows = n.rows.filter(r => !st.hidden.has('nudge:' + NU.keyOf(r)));
    /* Shaped like the Rhythm card — round tick, name, a when-pill on the
       right — but the tick and the row do different things here: the tick
       completes, the rest opens the reminder. */
    list = (
      <>
        {!rows.length ? <Empty>{n.counts.open ? 'Nothing due. Nothing coming.' : 'No reminders yet.'}</Empty> : null}
        {rows.map(item => {
          const late = NU.bucketOf(item, today) === 'overdue';
          const sub = NU.subLabel(item);
          return (
            <Box key={NU.keyOf(item)} className={'vs-rrow vs-nrow' + (late ? ' is-late' : '') + (NU.isUrgent(item) ? ' is-urgent' : '')} css={rowCss(t)}>
              <Box as="button" type="button" className="vs-rtick" title="Mark done" aria-label={'Mark done: ' + item.title} css={Object.assign(btn(t), tickCss(t, false))} onClick={e => { e.preventDefault(); ui.tickNudge(item); }} />
              <Box as="button" type="button" className="vs-row-body vs-nrow-body" title="Open this reminder" css={bodyCss} onClick={e => { e.preventDefault(); ui.openReminder(item); }}>
                <RowName>{item.title}</RowName>
                {sub ? <RowSub k="nudge">{sub}</RowSub> : null}
              </Box>
              <When k="nudge" late={late}>{NU.shortWhen(item, today)}</When>
            </Box>
          );
        })}
      </>
    );
  }
  const bits = [];
  if (n && !n.error && n.counts) {
    if (n.more) bits.push(`+${n.more} more in Rhythm`);
    else if (n.counts.someday) bits.push(`${n.counts.someday} with no date`);
  }
  return (
    <Card k="nudge" cls="vs-nudge">
      <CardHead k="nudge" title="Reminders" faint={c && c.due ? `${c.overdue} overdue · ${c.today} today` : 'from Rhythm'}>
        {!(n && n.unavailable) ? (
          <>
            <IconBtn sm icon="plus" title="Add a reminder" onClick={() => ui.runCommand('rhythm:reminders-add')} />
            <IconBtn sm icon="external-link" title="Open reminders in Rhythm" onClick={() => ui.runCommand('rhythm:open-reminders')} />
          </>
        ) : null}
      </CardHead>
      <List>{list}</List>
      {n && !n.error ? <CardFoot>{bits.join(' · ')}</CardFoot> : null}
    </Card>
  );
}

function RhythmCard() {
  const { ui, t, st } = useV();
  const r = st.rhythm;
  if (!r) return null;
  if (r.unavailable) {
    return (
      <Card k="rhythm" cls="vs-rhythm">
        <CardHead k="rhythm" title="Today" faint="from Rhythm" />
        <List><Empty>{ui.rhythmUnavailableText(r.unavailable, 'practices')}</Empty></List>
      </Card>
    );
  }
  const rows = ui.overlayPending(r.focus, st.rhythmPending);
  const h = !rows.length ? RH.emptyLabel(r) : null;
  const bits = [];
  /* With nothing in the list the hero line above already says what is left. */
  if (r.later && rows.length) bits.push(`${r.later} more when there's space`);
  if (r.done) bits.push(`${r.done} done today`);
  /* Rhythm's own label, so its streakMode (off / weeks / days) is honoured. */
  if (r.streakLabel) bits.push(r.streakLabel);
  return (
    <Card k="rhythm" cls="vs-rhythm">
      <CardHead k="rhythm" title="Today" faint="from Rhythm">
        <IconBtn sm icon="external-link" title="Open Rhythm" onClick={() => ui.runCommand('rhythm:open')} />
      </CardHead>
      <List>
        {/* Rhythm's own words for an empty day, so the two surfaces never say different things. */}
        {h ? <><Empty>{h.line}</Empty><Empty sub>{h.rest}</Empty></> : null}
        {rows.map(row => (
          <Box as="button" type="button" key={row.name} className={'vs-rrow' + (row.done ? ' is-done' : '')} aria-pressed={row.done ? 'true' : 'false'}
            css={Object.assign(btn(t), rowCss(t))} onClick={e => { e.preventDefault(); ui.tickRhythm(row, !row.done); }}>
            <Box as="span" className="vs-rtick" css={tickCss(t, row.done)}>{row.done ? <Ico name="check" /> : null}</Box>
            <Box className="vs-row-body" flex="1 1 auto" minW="0">
              <RowName done={row.done}>{row.name}</RowName>
              <RowSub k="rhythm">{[row.area, row.reason].filter(Boolean).join(' · ')}</RowSub>
            </Box>
            {row.whenLabel ? <When k="rhythm">{row.whenLabel}</When> : null}
          </Box>
        ))}
      </List>
      <CardFoot>{bits.join(' · ')}</CardFoot>
    </Card>
  );
}

function GymCard() {
  const { ui, t, st } = useV();
  const g = st.gym;
  const { small } = useSize('gym');
  let body;
  if (!g) body = <Empty>Reading plans…</Empty>;
  else if (!g.available) body = <Empty>No plans yet.</Empty>;
  else {
    const bits = [];
    if (g.doneToday.length) bits.push(`Done today: ${g.doneToday.join(', ')}`);
    if (g.last) bits.push(`Last: ${g.last.day || g.last.plan}${g.last.daysAgo === 0 ? ' today' : g.last.daysAgo === 1 ? ' yesterday' : ` ${g.last.daysAgo}d ago`}`);
    body = (
      <>
        {g.next ? (
          <>
            <Box className={'vs-gym-when' + (g.next.when === 'Today' ? ' is-today' : '')} title={g.next.date} fontSize="12px" fontWeight="600" textTransform="uppercase"
              letterSpacing="0.08em" color={g.next.when === 'Today' ? t.green : t.faint}>{g.next.when}</Box>
            {g.next.sessions.map((sn, i) => (
              <Box key={i} className="vs-gym-session" css={{ padding: '2px 0' }}>
                <Box className="vs-gym-day" fontSize={small ? '18px' : '22px'} fontWeight="600" letterSpacing="-0.02em" lineHeight="1.15">{sn.day}</Box>
                <RowSub k="gym">{sn.plan + (sn.items ? ` · ${sn.items} exercise${sn.items === 1 ? '' : 's'}` : '')}</RowSub>
              </Box>
            ))}
          </>
        ) : <Empty>Nothing scheduled this week.</Empty>}
        <CardFoot>{bits.join(' · ')}</CardFoot>
      </>
    );
  }
  return (
    <Card k="gym" cls="vs-gym">
      <CardHead k="gym" title="Gym" faint="next session">
        <IconBtn sm icon="dumbbell" title="Log a workout" onClick={() => ui.runCommand('gym-app:log-workout')} />
        <IconBtn sm icon="external-link" title="Open Gym" onClick={() => ui.runCommand('gym-app:open-gym')} />
      </CardHead>
      {body}
    </Card>
  );
}

function BudgetCard() {
  const { ui, t, st } = useV();
  const b = st.budget;
  const { small, compact } = useSize('budget');
  const head = (
    <CardHead k="budget" title="Budget" faint={b && b.periodLabel ? b.periodLabel : 'this period'}>
      <IconBtn sm icon="external-link" title="Open Budget" onClick={() => ui.runCommand('budget-app:open-budget')} />
    </CardHead>
  );
  const numCss = over => ({ fontSize: small ? '26px' : '34px', fontWeight: '600', letterSpacing: '-0.03em', lineHeight: '1', fontVariantNumeric: NUM, margin: '2px 0 0', color: over ? t.red : undefined });
  if (!b) {
    return (
      <Card k="budget" cls="vs-budget">
        {head}
        <Box className="vs-budget-num" css={numCss(false)}>…</Box>
        <CardFoot>{st.budgetBusy ? 'Reading the budget…' : ''}</CardFoot>
      </Card>
    );
  }
  if (b.error) return <Card k="budget" cls="vs-budget">{head}<Empty>{b.error}</Empty></Card>;
  const h = ui.budgetHeadline(b);
  /* Locked: say so and stop — budgetHeadline's header says why nothing else
     may be drawn. The way in is the Budget plugin's own gate. */
  if (h.state === 'locked') {
    return (
      <Card k="budget" cls="vs-budget">
        {head}
        <Empty>{h.label}</Empty>
        <CardFoot>Open Budget and tap Enter budget to show it here.</CardFoot>
      </Card>
    );
  }
  const max = Math.max(b.spent, b.budgeted, 1);
  const title = h.state === 'noBudget'
    ? `${BG.money(b.spent, b.currency)} spent — nothing is budgeted for this period yet`
    : `${BG.money(b.spent, b.currency)} spent of ${BG.money(b.budgeted, b.currency)} budgeted`;
  /* With no budget the big number already IS the spend; the line under it
     names it, in the hero's own word for that figure. */
  const sub = (h.state === 'noBudget' ? 'Total spent' : `${BG.money(b.spent, b.currency)} spent of ${BG.money(b.budgeted, b.currency)}`)
    + (b.daysLeft > 0 ? ` · ${b.daysLeft} day${b.daysLeft === 1 ? '' : 's'} left` : '');
  /* The Budget plugin's own figure carries its hero's caveats as sentences;
     Vista's fallback count names what it left out. */
  const fromApp = b.source === 'budget-app';
  const notes = fromApp ? (b.notes || []).slice() : [];
  if (!fromApp && b.uncategorised) notes.push(`${b.uncategorised} uncategorised`);
  if (!fromApp && b.foreign) notes.push(`${b.foreign} foreign-currency rows left out`);
  return (
    <Card k="budget" cls="vs-budget">
      {head}
      <Box className={'vs-budget-num' + (h.over ? ' is-over' : '')} title={title} css={numCss(h.over)}>{BG.money(h.amount, b.currency)}</Box>
      <Box className="vs-budget-lbl" css={{ margin: '-4px 0 0' }} fontSize="12px" fontWeight="600" textTransform="uppercase" letterSpacing="0.08em" color={t.faint}>{h.label}</Box>
      {h.meter ? (
        <Box className={'vs-meter' + (h.over ? ' is-over' : '')} position="relative" h="6px" borderRadius="3px" overflow="hidden" css={{ background: t.glass2, margin: '4px 0 0' }}>
          <Box className="vs-meter-fill" h="100%" borderRadius="3px" css={{ background: h.over ? t.redFill : t.ink }} transition="width 400ms ease"
            style={{ width: Math.min(100, (b.spent / max) * 100).toFixed(1) + '%' }} />
          {b.budgeted > 0 && b.spent > b.budgeted ? (
            <Box className="vs-meter-mark" position="absolute" top="-2px" bottom="-2px" w="2px" css={{ background: t.ink }} style={{ left: ((b.budgeted / max) * 100).toFixed(1) + '%' }} />
          ) : null}
        </Box>
      ) : null}
      <Box className="vs-budget-sub" fontSize="12.5px" color={t.dim}>{sub}</Box>
      {b.overCats.length && !compact ? (
        <Flex className="vs-budget-over" direction="column" gap="4px" css={{ margin: '2px 0 0', padding: '8px 0 0', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: t.line }}>
          {b.overCats.slice(0, 3).map(c => (
            <Flex key={c.category} className="vs-budget-over-row" justify="space-between" gap="10px" fontSize="12.5px">
              <Box as="span" className="vs-budget-over-name" minW="0" color={t.dim} css={ELLIPSIS}>{c.category}</Box>
              <Box as="span" className="vs-budget-over-amt" flex="none" color={t.red} fontVariantNumeric={NUM}>{BG.money(c.over, b.currency) + ' over'}</Box>
            </Flex>
          ))}
          {b.overCats.length > 3 ? <Box className="vs-budget-over-more" fontSize="11.5px" color={t.faint}>{`+${b.overCats.length - 3} more over`}</Box> : null}
        </Flex>
      ) : null}
      <CardFoot>{(fromApp ? `From Budget, as of ${b.asOfLabel}` : `Vista's own count from the Budget files, as of ${b.asOfLabel}`) + (notes.length ? ' · ' + notes.join(' · ') : '')}</CardFoot>
    </Card>
  );
}

function RecentCard() {
  const { ui, t } = useV();
  const files = ui.recentFiles();
  const now = Date.now();
  const css = Object.assign(btn(t, '8px 8px'), { display: 'flex', alignItems: 'center', gap: '11px', width: '100%', minWidth: '0', borderRadius: '10px', textAlign: 'left', color: t.ink, _hover: { background: t.glass2 } });
  return (
    <Card k="recent" cls="vs-recent">
      <CardHead k="recent" title="Recent" />
      <List>
        {!files.length ? <Empty>Nothing opened yet.</Empty> : files.map(f => {
          const slash = f.path.lastIndexOf('/');
          return (
            <Box as="button" type="button" key={f.path} className="vs-row" css={css} onClick={e => { e.preventDefault(); ui.openRecent(f, e); }}>
              <Ico name={S.fileIcon(f.extension)} color={t.dim} />
              <Box className="vs-row-body" flex="1 1 auto" minW="0">
                <RowName>{f.basename}</RowName>
                <RowSub k="recent">{slash > 0 ? f.path.slice(0, slash) : '/'}</RowSub>
              </Box>
              <Box className="vs-row-time" flex="none" fontSize="12px" color={t.faint} fontVariantNumeric={NUM}>{D.relTime(f.stat ? f.stat.mtime : now, now)}</Box>
            </Box>
          );
        })}
      </List>
    </Card>
  );
}

function StatsCard() {
  const { ui, t, st } = useV();
  const s = st.stats;
  const { size } = useSize('stats');
  const cols = size === 'small' ? 2 : size === 'wide' && !t.narrow ? 8 : 4;
  const cell = (key, value, name, onClick, title) => {
    const css = Object.assign(onClick ? btn(t, t.narrow ? '8px 8px 7px' : '10px 10px 9px') : { padding: t.narrow ? '8px 8px 7px' : '10px 10px 9px' }, {
      display: 'flex', flexDirection: 'column', alignItems: 'flex-start', borderRadius: '12px', background: t.statBg, textAlign: 'left', color: t.ink,
      borderWidth: '1px', borderStyle: 'solid', borderColor: 'transparent',
    }, onClick ? { _hover: { background: t.glass2, borderColor: t.line } } : {});
    const inner = (
      <>
        <Box className="vs-stat-value" fontSize={t.narrow ? '18px' : '21px'} fontWeight="600" letterSpacing="-0.02em" lineHeight="1.1" fontVariantNumeric={NUM} whiteSpace="nowrap">{s ? value : '…'}</Box>
        <Box className="vs-stat-label" css={{ margin: '3px 0 0' }} fontSize={t.narrow ? '10px' : '10.5px'} fontWeight="600" textTransform="uppercase" letterSpacing={t.narrow ? '0.04em' : '0.07em'} color={t.faint}>{name}</Box>
      </>
    );
    return onClick
      ? <Box as="button" type="button" key={key} className="vs-stat is-link" title={title || undefined} css={css} onClick={e => { e.preventDefault(); onClick(); }}>{inner}</Box>
      : <Box key={key} className="vs-stat" title={title || undefined} css={css}>{inner}</Box>;
  };
  const linkCss = Object.assign(btn(t), { color: t.dim, textDecoration: 'underline', textUnderlineOffset: '2px', _hover: { color: t.ink } });
  return (
    <Card k="stats" cls="vs-stats">
      <CardHead k="stats" title="Vault">
        <IconBtn sm busy={st.statsBusy} icon="refresh-cw" title="Recount" onClick={() => ui.gatherStats(true)} />
      </CardHead>
      <Grid className="vs-stat-grid" gridTemplateColumns={`repeat(${cols}, 1fr)`} gap={t.narrow ? '6px' : '8px'}>
        {cell('notes', s && fmtNum(s.notes), 'Notes')}
        {cell('words', s && fmtNum(s.words), 'Words')}
        {cell('tasks', s && fmtNum(s.tasksOpen), 'Open tasks', null, s ? `${s.tasksDone} done` : '')}
        {cell('links', s && fmtNum(s.links), 'Links')}
        {cell('tags', s && fmtNum(s.tags), 'Tags', null, s && s.topTags.length ? s.topTags.join('  ') : '')}
        {cell('orphans', s && fmtNum(s.orphans.length), 'Orphans', s ? () => ui.showOrphans() : null, 'Notes nothing links to, that link to nothing')}
        {cell('streak', s && fmtNum(s.journalStreak), s && s.journalStreak === 1 ? 'Day of journal' : 'Journal streak', null, 'Days in a row with a journal note')}
        {cell('today', s && fmtNum(s.modifiedToday), 'Edited today', null, s ? `${s.createdToday} created today · ${s.createdWeek} this week` : '')}
      </Grid>
      <CardFoot>
        {s ? `${fmtNum(s.attachments)} attachments · ${fmtNum(s.folders)} folders · ${fmtBytes(s.size)}` : (st.statsBusy ? 'Counting…' : '')}
        {s && s.unresolved.length ? (
          <>
            {' · '}
            <Box as="button" type="button" className="vs-inline-link" css={linkCss} onClick={e => { e.preventDefault(); ui.showUnresolved(); }}>
              <Box as="span" className="vs-btn-label">{`${s.unresolved.length} unresolved link${s.unresolved.length === 1 ? '' : 's'}`}</Box>
            </Box>
          </>
        ) : null}
      </CardFoot>
    </Card>
  );
}

/* ---- footer -------------------------------------------------------------- */

function Foot() {
  const { ui, t, st, s } = useV();
  return (
    <Flex as="footer" className="vs-foot" align="center" gap="8px" css={{ padding: '0 4px' }}>
      <Box as="span" className="vs-foot-text" fontSize="12px" color={t.faint} textTransform="capitalize" css={ELLIPSIS}>{st.photoLabel}</Box>
      <Spacer />
      {s.background === 'photos' ? <IconBtn icon="shuffle" title="Next photo" onClick={() => ui.nextPhoto()} /> : null}
      <IconBtn icon="sparkles" title="Background effect" onClick={e => ui.effectMenu(e.nativeEvent)} />
      <IconBtn icon="settings" title="Vista settings" onClick={() => ui.openSettings()} />
    </Flex>
  );
}
