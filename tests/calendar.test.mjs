import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const html = readFileSync(new URL('../public/calendar.html', import.meta.url), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const context = createContext({ document: { getElementById: () => ({}), addEventListener() {} } });
runInContext(script, context);
const evaluate = expr => JSON.parse(runInContext('JSON.stringify(' + expr + ')', context));
const info = iso => evaluate(`(() => { const [y,m,d] = "${iso}".split("-").map(Number); return getDayType(y,m-1,d,new Date(y,m-1,d).getDay()); })()`);

test('2027 holidays, mourning and all six transferred rest days match the official calendar', () => {
    const dates = ['01-01','01-02','01-04','01-20','03-08','03-09','03-10','03-20','03-21','03-22','03-23','03-24','03-25','03-26','05-09','05-10','05-16','05-17','05-18','05-28','06-15','06-26','06-28','11-08','11-09','12-31'].map(d => '2027-' + d);
    assert.deepEqual(evaluate('Object.keys(HOLIDAYS[2027])'), dates);
    for (const d of dates) {
        assert.equal(info(d).type, 'holiday', d);
        assert.equal(info(d).data.nonWorking, true, d);
    }
    assert.equal(info('2027-01-20').data.mourning, true);
    assert.equal(info('2027-05-18').data.transfer, true);
    assert.equal(info('2027-03-11').type, 'workday');
    assert.equal(info('2027-05-19').type, 'workday');
    assert.equal(info('2027-02-26').type, 'special');
    assert.equal(info('2027-02-26').data.nonWorking, false);
});

test('2027 has 241 working days, 124 days off and exactly 1922 hours across official monthly norms', () => {
    const months = evaluate('Array.from({length:12}, (_, m) => getMonthWorkStats(2027, m))');
    assert.deepEqual(months.map(m => m.hours), [143,160,119,176,135,158,176,176,176,168,160,175]);
    assert.deepEqual(months.map(m => m.workdays), [18,20,15,22,17,20,22,22,22,21,20,22]);
    assert.equal(months.reduce((s,m) => s+m.workdays,0), 241);
    assert.equal(months.reduce((s,m) => s+m.daysOff,0), 124);
    assert.equal(months.reduce((s,m) => s+m.hours,0), 1922);
    assert.equal(months.reduce((s,m) => s+m.shortened,0), 6);
    const shortened = ['01-19','03-19','05-27','06-14','06-25','12-30'].map(d => '2027-' + d);
    assert.deepEqual(evaluate('Object.keys(SHORTENED_DAYS_2027)'), shortened);
    shortened.forEach(d => assert.equal(info(d).type, 'shortened', d));
});

test('2026 holiday data preserves historical dates and correctly classifies mourning and rest days', () => {
    for (const d of ['2026-01-20','2026-03-27','2026-03-30','2026-05-29']) {
        assert.equal(info(d).data.nonWorking, true, d);
    }
    assert.equal(info('2026-09-27').data.nonWorking, true);
    assert.equal(evaluate('Array.from({length:12},(_,m)=>getMonthWorkStats(2026,m).workdays).reduce((a,b)=>a+b,0)'), 241);
});

test('calendar theme button toggles, reflects shared updates, and restores saved preference', async () => {
    const { installWorkspaceTheme } = await import('../shared/theme.mjs');
    const values = new Map();
    function setup() {
        const events = new Map();
        const elements = new Map();
        const getElement = id => {
            if (!elements.has(id)) {
                const attrs = new Map();
                const handlers = new Map();
                elements.set(id, { hidden: false, textContent: '', title: '',
                    setAttribute: (k,v) => attrs.set(k,v), getAttribute: k => attrs.get(k),
                    addEventListener: (type,fn) => handlers.set(type,fn),
                    click: () => handlers.get('click')?.()
                });
            }
            return elements.get(id);
        };
        const document = {
            documentElement: { dataset: {}, style: {}, classList: { toggle() {} } },
            getElementById: getElement, addEventListener() {}
        };
        const win = {
            document, frames: [], location: { origin: 'https://example.invalid' },
            localStorage: { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v) },
            matchMedia: () => ({ matches: false, addEventListener() {} }),
            CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
            addEventListener: (type,fn) => (events.get(type) || events.set(type, []).get(type)).push(fn),
            dispatchEvent: event => events.get(event.type)?.forEach(fn => fn(event))
        };
        win.parent = win;
        const theme = installWorkspaceTheme(win);
        const ctx = createContext({document, window: win});
        runInContext(script, ctx);
        runInContext('setupThemeToggle()', ctx);
        return { theme, document, button: getElement('calendarThemeBtn'), label: getElement('calendarThemeLabel'), sun: getElement('calendarThemeSun'), moon: getElement('calendarThemeMoon') };
    }
    let ui = setup();
    assert.equal(ui.document.documentElement.dataset.theme, 'light');
    assert.equal(ui.label.textContent, 'Dark mode');
    assert.equal(ui.sun.hidden, true);
    ui.button.click();
    assert.equal(ui.document.documentElement.dataset.theme, 'dark');
    assert.equal(ui.button.getAttribute('aria-pressed'), 'true');
    assert.equal(ui.label.textContent, 'Light mode');
    assert.equal(ui.moon.hidden, true);
    assert.equal(values.get('perashki:theme:v1'), 'dark');
    ui = setup();
    assert.equal(ui.theme.get(), 'dark');
    assert.equal(ui.label.textContent, 'Light mode');
    ui.theme.receive('light');
    assert.equal(ui.button.getAttribute('aria-pressed'), 'false');
    assert.equal(ui.label.textContent, 'Dark mode');
    ui.button.click();
    ui.button.click();
    assert.equal(ui.theme.get(), 'light');
    assert.equal(values.get('perashki:theme:v1'), 'light');
});
