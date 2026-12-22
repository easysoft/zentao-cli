import { expect, jest, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import workbuddy from '../connectors/workbuddy/connector-meta.json';
import workbuddyForm from '../connectors/workbuddy/token-schema.json';
import { readCommandReference, renderCommandExplorer } from '../site/command-explorer.js';
import { buildSearchIndex, loadDocumentation, renderDocumentationPage, renderLlmsTxt } from '../site/docs-generator.js';
import { renderAgentGuides } from '../site/guide-renderer.js';
import { agentGuides } from '../site/src/agent-guides.js';
import { BoatMotion, rippleOrigin, TurbineMotion } from '../site/src/lake.js';
import { columnProgress, lakeDensity, LakeEffects, lakeHeight, lakeWidth } from '../site/src/lake-effects.js';
import { paletteDelay, twilightDuration } from '../site/src/shore.js';
import { createDocumentSearch, groupMatches, searchExcerpt, type SearchEntry } from '../site/src/search.js';
import { pickVisitor, startVisits } from '../site/src/sky-visitors.js';
import { Conversation, startFirstSendCountdown, town } from '../site/src/task-demo.js';
import { ALL_MAINSTREAM_TARGETS, archiveName, CHECKSUMS } from '../scripts/standalone-assets.js';
import { brandDocument } from '../scripts/brand-config.js';

const home = renderAgentGuides(readFileSync('site/index.html', 'utf8'));
const reference = readFileSync('docs/command-reference.html', 'utf8');
const docsTemplate = readFileSync('site/docs-template.html', 'utf8');
const explorerPage = renderCommandExplorer(reference, docsTemplate, '');
const documents = loadDocumentation();
const searchSite = createDocumentSearch(buildSearchIndex(documents, reference));

test('both shores, construction layers and moving sprites match the lake pixel grid', async () => {
    const check = async (name: string, width: number, height: number) => {
        const image = new Bun.Image(Bun.file(`site/src/${name}.webp`));
        expect(await image.metadata()).toMatchObject({ width, height });
    };
    const width = lakeWidth * lakeDensity;
    const height = lakeHeight * lakeDensity;
    for (const theme of ['', '-night']) {
        await check('lake' + theme, width, height);
        await check('lake-banks' + theme, 3840, height);
    }
    for (const stage of ['meadow', 'hills', 'halls']) await check('lake-' + stage, width, 2 * height);
    await check('sailboat', 40 * lakeDensity, 36 * lakeDensity);
    await check('turbine', 60 * lakeDensity, 120 * 60 * lakeDensity);
    // Each sky sprite stacks a day and a night frame at the same scale.
    const visitors = [
        ['balloon', 44, 62], ['distant-balloon', 22, 31], ['kite', 68, 60],
        ['whale', 78, 49], ['glider', 80, 63], ['saucer', 66, 36],
    ] as const;
    for (const [name, w, h] of visitors) await check('sky/' + name, w * lakeDensity, 2 * h * lakeDensity);
});

test('sunrise and sunset keep the foreground legible when the visitor changes direction', () => {
    expect(paletteDelay(true, 0)).toBe(paletteDelay(false, 1));
    expect(paletteDelay(false, 0.2)).toBe(0);
    expect(paletteDelay(true, 0.8)).toBe(0);
    expect(paletteDelay(true, 0.25)).toBeGreaterThan(0);
    expect(paletteDelay(true, 0.25)).toBeLessThan(paletteDelay(true, 0));
    expect(paletteDelay(false, 0.75)).toBe(paletteDelay(true, 0.25));
});

test('both changes of daylight finish before the next town request', () => {
    for (const cue of ['morning', 'dusk']) {
        const turn = town.find(({ beats }) => beats.some(beat => beat.cue === cue))!;
        const start = turn.beats.find(beat => beat.cue === cue)!.at;
        expect(start + twilightDuration).toBeLessThanOrEqual(turn.duration);
    }
});

test('a gust spins up, coasts and hands rotation back to the base animation without a jump', () => {
    const wind = new TurbineMotion();
    const step = () => {
        const previous = wind.angle;
        wind.advance(0.05, false);
        return (wind.angle - previous + 360) % 360;
    };
    expect(step()).toBe(0);
    wind.accelerate();
    const turns = Array.from({ length: 90 }, step);
    expect(turns[0]).toBeGreaterThan(0);
    expect(turns[0]).toBeLessThan(turns[10]!);
    expect(turns[40]).toBeCloseTo(turns[10]!);
    expect(turns[65]).toBeLessThan(turns[40]!);
    expect(turns[65]).toBeGreaterThan(0);
    expect(turns[82]).toBe(0);
    expect(Math.max(...turns)).toBeLessThan(10);
    expect(turns.reduce((a, b) => a + b, 0)).toBeGreaterThan(360);
    expect(wind.boost).toBe(0);
});

test('tapping the turbine again extends the gust without multiplying speed', () => {
    const wind = new TurbineMotion();
    wind.accelerate();
    for (let i = 0; i < 40; i++) wind.advance(0.05, false);
    const before = wind.angle;
    wind.advance(0.05, false);
    const step = wind.angle - before;
    for (let i = 0; i < 60; i++) {
        const start = wind.angle;
        wind.accelerate();
        wind.advance(0.05, false);
        expect((wind.angle - start + 360) % 360).toBeCloseTo(step);
    }
    expect(wind.boost).toBeGreaterThan(0);
});

test('reduced motion limits the turbine to a short nudge', () => {
    const wind = new TurbineMotion();
    wind.accelerate();
    for (let i = 0; i < 10; i++) wind.advance(0.05, true);
    const rest = wind.angle;
    expect(rest).toBeGreaterThan(0);
    expect(rest).toBeLessThan(15);
    expect(wind.boost).toBe(0);
    wind.advance(0.1, true);
    expect(wind.angle).toBe(rest);
});

test('one gust crosses the lake before filling the sail, even with repeated taps', () => {
    const wind = new TurbineMotion();
    const boat = new BoatMotion();
    wind.accelerate();
    let arrivals = 0;
    const step = () => {
        if (wind.advance(0.05, false)) {
            arrivals++;
            boat.catchWind();
        }
        boat.advance(0.05, false);
    };
    for (let i = 0; i < 20; i++) {
        wind.accelerate();
        step();
    }
    expect(wind.travel).toBeGreaterThan(0.9);
    expect(boat.x).toBeCloseTo(0.505, 6);
    expect(boat.sailPower).toBe(0);
    for (let i = 0; i < 4; i++) step();
    expect(wind.travel).toBe(0);
    expect(boat.sailPower).toBeGreaterThan(0);
    expect(boat.sailPower).toBeLessThan(1);
    for (let i = 0; i < 13; i++) step();
    expect(boat.sailPower).toBe(1);
    const start = boat.x;
    step();
    const sailing = boat.x - start;
    expect(sailing).toBeGreaterThan(0.005 * 0.05);
    expect(sailing).toBeLessThan(0.081 * 0.05);
    for (let i = 0; i < 50; i++) step();
    expect(arrivals).toBe(1);
    expect(boat.sailPower).toBe(0);
    const end = boat.x;
    step();
    expect(boat.x - end).toBeCloseTo(0.005 * 0.05, 8);
});

test('wind and boat taps share a speed limit and respect reduced motion mid-gust', () => {
    const boat = new BoatMotion();
    boat.direction = -1;
    boat.catchWind();
    for (let i = 0; i < 6; i++) boat.advance(0.1, false);
    expect(boat.sailPower).toBe(1);
    const before = boat.x;
    boat.accelerate();
    boat.catchWind();
    boat.advance(0.1, false);
    expect(boat.x - before).toBeCloseTo(0.0081, 8);
    const wind = new TurbineMotion();
    wind.accelerate();
    wind.advance(0.1, false);
    expect(wind.travel).toBeGreaterThan(0);
    expect(wind.advance(0.1, true)).toBe(false);
    expect(wind.travel).toBe(0);
    boat.advance(0.1, true);
    expect(boat.sailPower).toBe(0);
    expect(boat.breeze).toBe(0);
});

test('replay cancels a paused gust and releases the sail without rewinding the scene', () => {
    const wind = new TurbineMotion();
    const boat = new BoatMotion();
    wind.accelerate();
    wind.advance(0.35, false);
    const angle = wind.angle;
    expect(wind.travel).toBeGreaterThan(0);
    wind.stopGust();
    expect(wind.boost).toBe(0);
    expect(wind.travel).toBe(0);
    expect(wind.advance(1.1, false)).toBe(false);
    expect(wind.angle).toBe(angle);
    wind.accelerate();
    expect(wind.advance(1.1, false)).toBe(true);
    boat.catchWind();
    boat.advance(0.4, false);
    const position = boat.x;
    expect(boat.sailPower).toBe(1);
    boat.releaseWind();
    expect(boat.sailPower).toBe(0);
    expect(boat.breeze).toBe(0);
    expect(boat.x).toBe(position);
    boat.advance(0.1, false);
    expect(boat.x - position).toBeCloseTo(0.0005, 8);
});

test('a returning boat slows down before the gust arrives, then sails east', () => {
    const boat = new BoatMotion();
    const wind = new TurbineMotion();
    boat.direction = -1;
    wind.accelerate();
    const distances: number[] = [];
    for (let step = 0; step < 28; step++) {
        if (wind.advance(0.05, false)) boat.catchWind();
        const before = boat.x;
        boat.advance(0.05, false, wind.travel);
        distances.push(boat.x - before);
    }
    expect(distances[0]).toBeLessThan(0);
    expect(distances[19]).toBeGreaterThan(distances[0]!);
    expect(distances[19]).toBeLessThan(0);
    expect(distances.at(-1)).toBeGreaterThan(0);
});

test('repeated gusts keep the boat moving east until the wind subsides', () => {
    for (const start of [0.37, 0.5, 0.63, 0.649]) {
        const boat = new BoatMotion();
        boat.x = start;
        boat.direction = -1;
        boat.catchWind();
        expect(boat.x).toBe(start);
        for (let step = 0; step < 45; step++) {
            if (step === 15) boat.catchWind();
            const before = boat.x;
            boat.advance(0.05, false);
            expect(boat.direction).toBe(1);
            expect(boat.x).toBeGreaterThanOrEqual(before);
            expect(boat.x).toBeLessThanOrEqual(0.65);
        }
        expect(boat.x).toBeGreaterThan(start);
        for (let step = 0; step < 600 && boat.direction > 0; step++) boat.advance(0.1, false);
        expect(boat.breeze).toBe(0);
        expect(boat.direction).toBe(-1);
    }
});

test('east halls rise in order and each column settles once without moving backwards', () => {
    const starts = [0.72, 1.58, 2.39];
    const columns = [12, 20, 15];
    for (const [index, count] of columns.entries()) {
        const midway = starts[index]!;
        if (index > 0) expect(columnProgress(midway, index - 1, 0)).toBe(1);
        if (index < 2) expect(columnProgress(midway, index + 1, 0)).toBe(0);
        const heights = Array.from({ length: count }, (_, i) => columnProgress(midway, index, i));
        expect(Math.min(...heights)).toBeGreaterThan(0);
        expect(Math.max(...heights)).toBeLessThan(1);
        expect(new Set(heights).size).toBeGreaterThan(1);
        for (let column = 0; column < count; column++) {
            const samples = Array.from({ length: 31 }, (_, i) => columnProgress(i / 10, index, column));
            expect(samples[0]).toBe(0);
            expect(samples.at(-1)).toBe(1);
            expect(samples).toEqual([...samples].sort((a, b) => a - b));
        }
    }
});

test('replay and reduced motion cancel pending lake effects before any canvas is allocated', () => {
    const motion = Object.assign(new EventTarget(), { matches: false });
    const scene = {} as HTMLElement;
    const effects = new LakeEffects(scene, motion as MediaQueryList);
    expect(effects.active).toBe(false);
    effects.celebrate('lights');
    expect(effects.active).toBe(true);
    effects.reset();
    expect(effects.active).toBe(false);
    effects.celebrate('review');
    expect(effects.active).toBe(true);
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    expect(effects.active).toBe(false);
    effects.celebrate('review');
    effects.celebrate('lights');
    effects.build(scene, {} as HTMLImageElement);
    expect(effects.active).toBe(false);
});

test('each sky visitor has one accessible control and the saucer has a 2% chance without repeats', async () => {
    const visitors: string[] = [];
    const parser = new HTMLRewriter().on('.hero-copy .sky-visitors button[hidden]', {
        element(el) {
            expect(el.getAttribute('type')).toBe('button');
            expect(el.getAttribute('aria-label')).toBeTruthy();
            visitors.push(el.getAttribute('class')!);
        },
    });
    await parser.transform(new Response(home)).text();
    expect(visitors).toEqual(['balloon', 'kite', 'whale', 'glider', 'saucer']);
    for (const last of [undefined, ...visitors]) {
        const draws = Array.from({ length: 1200 }, (_, i) => pickVisitor(last, (i + 0.5) / 1200));
        expect(new Set(draws)).toEqual(new Set(visitors.filter(name => name !== last)));
        expect(draws.filter(name => name === 'saucer')).toHaveLength(last === 'saucer' ? 0 : 24);
    }
    expect(pickVisitor(undefined, 0.02)).toBe('balloon');
    expect(pickVisitor('saucer', 0)).toBe('balloon');
});

test('sky rotation pauses for interaction or an inactive page and resumes the remaining stay only once', () => {
    jest.useFakeTimers();
    try {
        const visits: string[] = [];
        const run = startVisits(name => visits.push(name), () => 0.5);
        expect(visits).toEqual(['kite']);
        run(true);
        jest.advanceTimersByTime(30_000);
        run(false);
        jest.advanceTimersByTime(90_000);
        run(true);
        run(true);
        jest.advanceTimersByTime(14_999);
        expect(visits).toEqual(['kite']);
        jest.advanceTimersByTime(1);
        expect(visits).toEqual(['kite', 'whale']);
        jest.advanceTimersByTime(45_000);
        expect(visits).toEqual(['kite', 'whale', 'kite']);
        run(false);
    } finally {
        jest.useRealTimers();
    }
});

test('closing chat keeps the rare visitor for a full new interval, even when closing offscreen', () => {
    jest.useFakeTimers();
    try {
        const visits: string[] = [];
        const rolls = [0, 0, 0.75, 0.99, 0.5];
        const run = startVisits(name => visits.push(name), () => rolls.shift()!);
        run(true);
        jest.advanceTimersByTime(34_999);
        run(false);
        jest.advanceTimersByTime(60_000);
        run(false, true);
        jest.advanceTimersByTime(60_000);
        run(true);
        jest.advanceTimersByTime(49_999);
        expect(visits).toEqual(['saucer']);
        jest.advanceTimersByTime(1);
        expect(visits).toEqual(['saucer', 'glider']);
        run(false);
    } finally {
        jest.useRealTimers();
    }
});

test('the boat offers a separate entry point to the initially inert town conversation', async () => {
    const panels: string[] = [];
    const targets: string[] = [];
    let invitation = '';
    let label = '';
    let boats = 0;
    const parser = new HTMLRewriter()
        .on('.hero-demo[inert]', {
            element(element) { panels.push(element.getAttribute('id')!); },
        })
        .on('.lake-scene .boat-position > button.chat-invite', {
            element(element) {
                expect(element.getAttribute('type')).toBe('button');
                label = element.getAttribute('aria-label')!;
                expect(element.hasAttribute('hidden')).toBe(false);
                targets.push(element.getAttribute('aria-controls')!);
            },
            text(chunk) { invitation += chunk.text; },
        })
        .on('.lake-scene .boat-position > button.sailboat', { element() { boats++; } });
    await parser.transform(new Response(home)).text();
    expect(panels).toEqual(['panel-task']);
    expect(targets).toEqual(panels);
    expect(invitation.trim()).toBe('开始对话');
    expect(label).toContain(invitation.trim());
    expect(label).toContain('Agent');
    expect(boats).toBe(1);
});

test('the town conversation opens with only the greeting and an unsent first request', async () => {
    let greeting = '';
    let draft = '';
    let hiddenQuestions = 0;
    let hiddenResults = 0;
    const sends: string[] = [];
    const actions: string[] = [];
    const parser = new HTMLRewriter()
        .on('#panel-task .question[hidden]', { element() { hiddenQuestions++; } })
        .on('#panel-task .answer [role=status] .demo-results[hidden]', { element() { hiddenResults++; } })
        .on('#panel-task .answer p', { text(chunk) { greeting += chunk.text; } })
        .on('#request-task', { text(chunk) { draft += chunk.text; } })
        .on('.hero-demo .composer button.send', {
            element(element) {
                expect(element.getAttribute('type')).toBe('button');
                sends.push(element.getAttribute('aria-describedby')!);
            },
        })
        .on('#panel-task .chat-actions button', {
            element(element) {
                expect(element.getAttribute('type')).toBe('button');
                expect(element.hasAttribute('hidden')).toBe(actions.length === 0);
                actions.push('');
            },
            text(chunk) { actions[actions.length - 1] += chunk.text; },
        });
    await parser.transform(new Response(home)).text();
    expect(greeting).toBe('我们从哪里开始？');
    expect(draft).toBe(town[0]!.request);
    expect(hiddenQuestions).toBe(1);
    expect(hiddenResults).toBe(3);
    expect(sends).toEqual(['request-task']);
    expect(actions.map(text => text.trim())).toEqual(['重新体验', '关闭']);
    expect(home).not.toMatch(/data-demo=|对话场景|模拟对话|查看调用命令|复制通用提问/);
    for (const { request, beats, duration } of town) {
        expect(request).not.toContain('天黑前');
        expect(beats[0]!.at).toBe(0);
        expect(beats[0]!.source).toBeTruthy();
        expect(beats[0]!.command).toBeTruthy();
        for (let i = 1; i < beats.length; i++) expect(beats[i]!.at).toBeGreaterThan(beats[i - 1]!.at);
        expect(beats.at(-1)!.at).toBeLessThan(duration);
    }
});

test('the first draft sends once after five seconds unless the visitor sends or moves on', () => {
    jest.useFakeTimers();
    try {
        for (const action of ['wait', 'click', 'blur', 'close']) {
            const counter = { textContent: '' };
            const send = new EventTarget() as HTMLButtonElement;
            Object.assign(send, {
                querySelector: () => counter,
                click: () => send.dispatchEvent(new Event('click')),
            });
            let clicks = 0;
            send.addEventListener('click', () => clicks++);
            const cancel = startFirstSendCountdown(send);
            expect(counter.textContent).toBe('5s');
            jest.advanceTimersByTime(1000);
            expect(counter.textContent).toBe('4s');
            if (action === 'wait') {
                jest.advanceTimersByTime(3999);
                expect(counter.textContent).toBe('1s');
                expect(clicks).toBe(0);
                jest.advanceTimersByTime(1);
            } else if (action === 'close') {
                cancel();
                expect(counter.textContent).toBe('');
                startFirstSendCountdown(send);
                jest.advanceTimersByTime(4000);
                expect(counter.textContent).toBe('1s');
                expect(clicks).toBe(0);
                jest.advanceTimersByTime(1000);
            } else {
                send.dispatchEvent(new Event(action));
            }
            expect(counter.textContent).toBe('');
            jest.advanceTimersByTime(10000);
            expect(clicks).toBe(action === 'blur' ? 0 : 1);
            expect(counter.textContent).toBe('');
        }
    } finally {
        jest.useRealTimers();
    }
});

test('a turn hides the next request, ignores repeat sends and waits for another click after replying', () => {
    jest.useFakeTimers();
    try {
        const turns = town;
        const cues: string[] = [];
        let replies = 0;
        const chat = new Conversation(turns, ({ cue }) => { if (cue) cues.push(cue); }, () => replies++);
        expect(chat.next).toBe(turns[0]);
        expect(cues).toEqual([]);
        chat.send(false);
        chat.send(false);
        jest.advanceTimersByTime(turns[0]!.duration - 1);
        expect(chat.next).toBeUndefined();
        expect(chat.finished).toBe(false);
        expect(replies).toBe(0);
        jest.advanceTimersByTime(60000);
        expect(chat.next).toBe(turns[1]);
        expect(replies).toBe(1);
        expect(cues).toEqual(['morning']);

        // Restart while the second request is pending, then send the first again.
        chat.send(false);
        jest.advanceTimersByTime(100);
        chat.reset();
        chat.send(false);
        jest.runAllTimers();
        expect(cues).toEqual(['morning', 'morning']);
        expect(replies).toBe(2);
        expect(chat.next).toBe(turns[1]);
    } finally {
        jest.useRealTimers();
    }
});

test('the second call waits for the task lookup and a restart cancels it', () => {
    jest.useFakeTimers();
    try {
        const commands: string[] = [];
        const chat = new Conversation(town, ({ command }) => { if (command) commands.push(command); }, () => {});
        chat.send(true);
        chat.send(true);
        chat.send(false);
        expect(commands).toEqual(['task', 'story', 'task-get']);
        chat.reset();
        jest.runAllTimers();
        expect(commands).not.toContain('story-get');
        expect(chat.next).toBe(town[0]);
        for (let i = 0; i < 3; i++) chat.send(true);
        expect(commands.slice(-2)).toEqual(['task-get', 'story-get']);
    } finally {
        jest.useRealTimers();
    }
});

test('reduced motion completes just the submitted turn and a review can be interrupted', () => {
    jest.useFakeTimers();
    try {
        const turns = town;
        const cues: string[] = [];
        const progress: number[] = [];
        let replies = 0;
        const chat = new Conversation(turns, ({ cue, completed }) => {
            if (cue) cues.push(cue);
            if (completed !== undefined) progress.push(completed);
        }, () => replies++);
        for (let i = 0; i < turns.length - 1; i++) {
            chat.send(true);
            expect(chat.next).toBe(turns[i + 1]);
            expect(replies).toBe(i + 1);
        }
        expect(progress).toEqual([0, 1, 2]); // Both Bugs were fixed before review.
        progress.length = 0;
        chat.send(false);
        const firstCheck = turns.at(-1)!.beats.find((step) => step.completed === 1)!;
        jest.advanceTimersByTime(firstCheck.at);
        expect(progress).toEqual([0, 1]);
        chat.reset();
        jest.runAllTimers();
        expect(progress).toEqual([0, 1]);
        expect(cues).not.toContain('fireworks');
        expect(chat.next).toBe(turns[0]);
        for (const _ of turns) chat.send(true);
        expect(chat.finished).toBe(true);
        expect(chat.next).toBeUndefined();
        expect(progress.slice(-4)).toEqual([0, 1, 2, 3]);
        expect(replies).toBe(2 * turns.length - 1);
    } finally {
        jest.useRealTimers();
    }
});

test('one conversation covers requirements, construction, Bug checks and final acceptance in order', async () => {
    const turns = town;
    const tasks: string[] = [];
    const controls: string[] = [];
    let hallCount = 0;
    const parser = new HTMLRewriter()
        .on('#results-task li code', {
            text(chunk) { if (chunk.text) tasks.push(chunk.text); },
        })
        .on('.lake-scene button[id]', {
            element(element) { controls.push(element.getAttribute('id')!); },
        })
        .on('#east-halls svg > path', {
            element(element) {
                expect(element.getAttribute('d')).toBeTruthy();
                hallCount++;
            },
        });
    await parser.transform(new Response(home)).text();
    expect(tasks).toEqual(['#108', '#109', '#112']);
    expect(turns.filter((turn) => turn.task).map((turn) => '#' + turn.task)).toEqual(tasks);
    expect(turns.map((turn) => turn.topic)).toEqual(['task', 'story', 'task', 'task', 'task', 'bug', 'task']);
    expect(turns.map(({ beats }) => beats.map(({ cue }) => cue).filter(Boolean))).toEqual([
        ['morning'], ['survey'], ['wind'], ['halls'], ['buildings', 'dusk'],
        ['check-wind', 'check-lights'], ['review', 'fireworks'],
    ]);
    expect(turns[0]!.beats.map(({ rows }) => rows).filter(Boolean)).toEqual([1, 2, 3]);
    expect(turns.slice(0, -2).flatMap(({ beats }) => beats).every((beat) => beat.completed === undefined)).toBe(true);
    const bugs = turns.at(-2)!.beats;
    expect(bugs.map(({ completed }) => completed).filter((n) => n !== undefined)).toEqual([0, 1, 2]);
    expect(home).toContain('#329</code>风停后帆船仍在加速');
    expect(home).toContain('#335</code>关灯后倒影没有消失');
    const review = turns.at(-1)!.beats;
    expect(review.map(({ completed }) => completed).filter((n) => n !== undefined)).toEqual([0, 1, 2, 3]);
    expect(review.at(-1)).toMatchObject({ completed: tasks.length, cue: 'fireworks' });
    expect(hallCount).toBe(3);
    for (const id of ['wind-turbine', 'east-halls', 'twin-towers']) expect(controls).toContain(id);
    expect(home).toContain('#86</code>湖畔小镇');
    expect(home).toContain('--search=小镇');
});

test('each turn shows its own copyable read-only calls inside the answer and uses a generic guide prompt', async () => {
    const commands: string[] = [];
    const lines: string[] = [];
    const copies: string[] = [];
    const parser = new HTMLRewriter()
        .on('#panel-task .answer .chat-commands[hidden] .command-line[hidden] code[data-cli-command]', {
            element(element) {
                commands.push(element.getAttribute('id')!);
                lines.push('');
            },
            text(chunk) { lines[lines.length - 1] += chunk.text; },
        })
        .on('#panel-task .chat-commands [data-copy-target]', {
            element(element) { copies.push(element.getAttribute('data-copy-target')!); },
        });
    await parser.transform(new Response(home)).text();
    const calls = town.map(({ beats }) => beats.flatMap(({ command }) => command ? [`demo-${command}`] : []));
    expect(calls).toEqual([
        ['demo-task'], ['demo-story'], ['demo-task-get', 'demo-story-get'], ['demo-task-get'],
        ['demo-task-get'], ['demo-bug'], ['demo-task'],
    ]);
    expect([...commands].sort()).toEqual([...new Set(calls.flat())].sort());
    expect(copies).toEqual(commands);
    expect(lines).toEqual([
        'zentao my tasks --fields=id,name,status', 'zentao task get 108', 'zentao story get 86',
        "zentao bug list --product=1 --all --filter 'status=active' --fields=id,title,status",
        'zentao story list --product=1 --all --search=小镇 --search-fields=title --fields=id,title,status',
    ]);
    expect(home).not.toContain('zentao task finish');
    const prompt = home.match(/id="guide-prompt"[^>]*>([^<]+)</)?.[1];
    expect(prompt).toContain('等我选一项后，读取关联需求');
    expect(prompt).not.toMatch(/\d/);
});

test('ripples start where the water was tapped, including on a cropped mobile panorama', () => {
    const water = { left: -8, top: 660, width: 400, height: 12 };
    expect(rippleOrigin({ clientX: 92, clientY: 669, detail: 1 }, water)).toEqual({ x: 0.25, y: 0.75 });
    expect(rippleOrigin({ clientX: 312, clientY: 666, detail: 2 }, water)).toEqual({ x: 0.8, y: 0.5 });
    expect(rippleOrigin({ clientX: 152, clientY: 651, detail: 1 }, water)).toEqual({ x: 0.4, y: 0.25 });
    expect(rippleOrigin({ clientX: 0, clientY: 0, detail: 0 }, water)).toEqual({ x: 0.5, y: 0.6 });
});

test('the lake boat briefly accelerates and eases back into its original pace', () => {
    const boat = new BoatMotion();
    boat.advance(0.1, false);
    const drift = boat.x - 0.5;
    expect(drift).toBeGreaterThan(0);
    boat.accelerate();
    const start = boat.x;
    boat.advance(0.1, false);
    const sprint = boat.x - start;
    expect(sprint).toBeGreaterThan(10 * drift);
    for (let i = 0; i < 14; i++) boat.advance(0.1, false);
    const middle = boat.x;
    boat.advance(0.1, false);
    expect(boat.x - middle).toBeLessThan(sprint);
    expect(boat.x - middle).toBeGreaterThan(drift);
    for (let i = 0; i < 7; i++) boat.advance(0.1, false);
    const end = boat.x;
    boat.advance(0.1, false);
    expect(boat.x - end).toBeCloseTo(drift, 8);
});

test('even repeated clicks keep the boat in open water and turn it around at both shores', () => {
    const boat = new BoatMotion();
    let turns = 0;
    let distance = 0;
    let largestStep = 0;
    for (let i = 0; i < 200; i++) {
        const { x, direction } = boat;
        boat.accelerate();
        boat.advance(0.05, false);
        if (boat.direction !== direction) turns++;
        distance = Math.max(distance, Math.abs(boat.x - 0.5));
        largestStep = Math.max(largestStep, Math.abs(boat.x - x));
    }
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(distance).toBeCloseTo(0.15, 2);
    expect(distance).toBeLessThanOrEqual(0.15);
    expect(largestStep).toBeLessThan(0.005);
});

test('reduced motion keeps the boat still except for a short user-initiated trip', () => {
    const boat = new BoatMotion();
    boat.advance(0.1, true);
    expect(boat.x).toBe(0.5);
    boat.accelerate();
    for (let i = 0; i < 30; i++) boat.advance(0.1, true);
    const stopped = boat.x;
    expect(stopped).toBeGreaterThan(0.5);
    expect(stopped).toBeLessThan(0.53);
    boat.advance(0.1, true);
    expect(boat.x).toBe(stopped);
});

test('both installers link every release asset directly and omit downloads for custom brands', async () => {
    const latest = 'https://github.com/easysoft/zentao-cli/releases/latest/download/';
    const expected = [...ALL_MAINSTREAM_TARGETS.map(archiveName), CHECKSUMS].sort();
    for (const prefix of ['', 'deploy-']) {
        const links: string[] = [];
        await new HTMLRewriter().on(`#${prefix}panel-standalone a`, {
            element(element) {
                const href = element.getAttribute('href')!;
                if (href.startsWith(latest)) links.push(href.slice(latest.length));
            },
        }).transform(new Response(home)).text();
        expect(links.sort()).toEqual(expected);
        expect(home).toContain(`data-${prefix}install="standalone"`);
    }
    expect(home.match(/href="\?install=standalone#start"/g)).toHaveLength(2);
    const brand = { displayName: 'Example', commandName: 'example', packageName: 'example-cli',
        homepage: 'https://example.com/', repository: 'https://github.com/example/cli' };
    const branded = brandDocument(home, brand);
    expect(branded).not.toMatch(/tab-standalone|panel-standalone|(?:install|deploy)=standalone|releases\/latest\/download/);
    expect(branded).toContain('data-install="npm"');
    expect(branded).toContain('data-deploy-install="npm"');
    expect(branded).toContain('example mcp-server https://');
    expect(branded).toContain(brand.repository);
});

test('the server guide starts MCP without running personal CLI setup', () => {
    const deployment = home.split('id="deploy"')[1]!.split('aria-labelledby="faq-title"')[0]!;
    expect([...deployment.matchAll(/data-deploy-install="([^"]+)"/g)].map(match => match[1]))
        .toEqual(['npm', 'bun', 'standalone']);
    expect(deployment).not.toMatch(/data-cli-command|data-install=|npx|zentao login|zentao product list/);
    expect(deployment).toContain('zentao mcp-server https://zentao.example.com');
    expect(deployment).toContain('curl http://127.0.0.1:9090/healthz');
    expect(deployment).toContain('https://mcp.example.com/start');
    expect(deployment).toContain('/start/token');
    expect(deployment).toContain('docs/mcp-server.html');
    expect(deployment).toContain('docs/mcp-user-guide.html');
    for (const file of ['docs/mcp-server.md', 'docs/mcp-server-standalone.md', 'docs/mcp-server.html']) {
        const guide = readFileSync(file, 'utf8');
        expect(guide, file).toContain('https://zentao-cli.catou.se/?deploy=standalone#deploy');
        expect(guide, file).not.toContain('?install=standalone#start');
    }
});

test('site headers share the search, one theme button and links to both setup guides', () => {
    const docs = docsTemplate;
    const explorer = explorerPage;
    for (const page of [home, docs, explorer]) {
        const nav = page.match(/<nav id="navigation"[^>]*>([\s\S]*?)<\/nav>/)![1];
        expect([...nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(match => match[1]))
            .toEqual(['接入指南', '部署 MCP', '文档', '命令查询']);
        expect(nav).toContain(page === home ? 'href="#deploy"' : 'href="../index.html#deploy"');
    }
    for (const page of [home, docs, explorer]) {
        expect(page.match(/<button\b[^>]*\btheme-toggle\b/g)).toHaveLength(1);
        expect(page.match(/<button\b[^>]*\bsearch-trigger\b/g)).toHaveLength(1);
        expect(page.match(/\bid="copy-status"/g)).toHaveLength(1);
        expect(page).toContain('zentao-site-theme');
    }
    expect(docs).toContain('<a href="./index.html" aria-current="page">文档</a>');
    expect(explorer).toContain('<a href="./command-explorer.html" aria-current="page">命令查询</a>');
    expect(explorer.match(/<nav id="navigation"[\s\S]*?<\/nav>/)![0].match(/aria-current/g)).toHaveLength(1);
    // The command filter stays inside the reader, next to the list it narrows.
    expect(explorer.match(/id="search"/g)).toHaveLength(1);
    expect(explorer.indexOf('id="search"')).toBeGreaterThan(explorer.indexOf('class="results-tools"'));
    expect(explorer).not.toContain('id="theme"');
    expect(explorer).not.toContain("$('theme')");
    expect(explorer).not.toContain('zentao-reference-theme');
});

test('each guide has one tab, mobile option and panel, and all controls have targets', async () => {
    const ids = new Set<string>();
    const targets = new Set<string>();
    const tabs: string[] = [];
    const options: string[] = [];
    const panels: string[] = [];
    const parser = new HTMLRewriter().on('*', {
        element(element) {
            const id = element.getAttribute('id');
            if (id) {
                expect(ids.has(id), 'Duplicate id ' + id).toBe(false);
                ids.add(id);
                if (id.startsWith('guide-panel-')) panels.push(id.slice('guide-panel-'.length));
            }
            const guide = element.getAttribute('data-guide');
            if (guide) tabs.push(guide);
            if (element.tagName === 'option') options.push(element.getAttribute('value')!);
            for (const attribute of ['aria-labelledby', 'aria-controls', 'data-copy-target']) {
                const names = element.getAttribute(attribute);
                if (names) for (const name of names.split(/\s+/)) targets.add(name);
            }
        },
    });
    await parser.transform(new Response(home)).text();
    const clients = [...agentGuides.map(guide => guide.id), 'cli'];
    expect(tabs).toEqual(clients);
    expect(options).toEqual(clients);
    expect(panels).toEqual(clients);
    expect([...targets].filter(target => !ids.has(target))).toEqual([]);
});

test('the shared method selector covers each client recipe and its default', async () => {
    const methods: string[] = [];
    const recipes = new Map<string, { kind: string; hidden: boolean }[]>();
    let current = '';
    const parser = new HTMLRewriter()
        .on('.method-options input[type="radio"][name="method"]', {
            element(element) { methods.push(element.getAttribute('data-method')!); },
        })
        .on('.integration-panel', {
            element(element) {
                current = element.getAttribute('id')!.slice('guide-panel-'.length);
                recipes.set(current, []);
            },
        })
        .on('.integration-panel [data-kind]', {
            element(element) {
                const kind = element.getAttribute('data-kind')!;
                expect(element.getAttribute('id')).toBe(`guide-${kind}-${current}-body`);
                recipes.get(current)!.push({ kind, hidden: element.hasAttribute('hidden') });
            },
        });
    await parser.transform(new Response(home)).text();
    expect(methods.sort()).toEqual(['connector', 'mcp', 'skill']);
    for (const { id, connector, skill } of agentGuides) {
        const primary = connector ? 'connector' : skill ? 'skill' : undefined;
        const expected = primary ? [primary, 'mcp'] : ['mcp'];
        expect(recipes.get(id), id).toEqual(expected.map((kind, index) => ({ kind, hidden: index > 0 })));
    }
    expect(recipes.get('cli')).toEqual([]);
});

test('MCP recipes survive HTML rendering with their original line breaks and indentation', async () => {
    const snippets = new Map<string, string>();
    let current = '';
    await new HTMLRewriter().on('code[id^="guide-mcp-"]', {
        element(element) {
            current = element.getAttribute('id')!.slice('guide-mcp-'.length);
            snippets.set(current, '');
        },
        text(node) { snippets.set(current, snippets.get(current) + node.text); },
    }).transform(new Response(home)).text();
    for (const { id, mcp } of agentGuides) {
        const snippet = snippets.get(id)?.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
        expect(snippet, id).toBe(mcp.code);
        if (mcp.kind === 'config') expect(JSON.parse(snippet!)).toBeObject();
    }
});

test('WorkBuddy documents the native sign-in form separately from the local CLI configuration', () => {
    const guide = agentGuides.find(item => item.id === 'workbuddy')!;
    const connector = guide.connector!;
    expect(connector.setup).toContain(workbuddy.name);
    expect(connector.setup).toContain(workbuddy.minWorkbuddyVersion.replace(/\.0$/, ''));
    for (const field of workbuddyForm.fields) expect(connector.credentials).toContain(field.label);
    expect(connector.verify).toContain('zentao_profile');
    expect(home).toContain('data-method="connector"');
    expect(home).toContain('href="./docs/use-zentao-in-agents.html#workbuddy"');

    const article = readFileSync('docs/use-zentao-in-agents.md', 'utf8')
        .replaceAll('\r\n', '\n').split('## WorkBuddy\n')[1].split('\n## ')[0];
    expect(article).toContain(guide.mcp.path!);
    const example = JSON.parse(article.match(/```json\n([\s\S]+?)\n```/)![1]);
    expect(example).toEqual(JSON.parse(guide.mcp.code));
    expect(example).toEqual({ mcpServers: { zentao: { command: 'zentao', args: ['mcp'] } } });
});

test('all homepage command links target existing entries that can be composed', () => {
    const original = readCommandReference(reference);
    const explorer = readCommandReference(explorerPage);
    const entries = new Map(explorer.entries.map(entry => [entry.id, entry]));
    expect(entries.size).toBe(original.entries.length);
    for (const match of home.matchAll(/command-explorer\.html#([\w-]+)/g)) {
        expect(entries.has(match[1]), match[1]).toBe(true);
    }
    const actions = original.entries.filter(entry => entry.id.startsWith('action-'));
    expect(actions).toHaveLength(original.actionCount);
    for (const action of actions) {
        const rendered = entries.get(action.id)!;
        expect(rendered.description, action.id).not.toBe(action.title);
        expect(rendered.contract?.tool, action.id).toBe('zentao_' + action.id.split('-')[1]);
        expect(rendered.help, action.id).toContain('Usage:');
        expect(rendered.html, action.id).not.toContain('<table>');
    }
    expect(explorerPage).toContain('id="composer"');
    expect(explorerPage).toContain('对 Agent 说');
});

test('the documentation home offers three starting paths and keeps the overview on its own page', () => {
    const pages = new Map(documents.map(page => [page.fileName, page]));
    const homePage = pages.get('index.html')!;
    const overview = pages.get('overview.html')!;
    expect(homePage.title).toBe('文档首页');
    expect(homePage.content).toContain('接入 Agent');
    expect(homePage.content).toContain('在终端使用');
    expect(homePage.content).toContain('为团队部署');
    expect(homePage.content).toContain('command-explorer.html#action-my-tasks');
    expect(homePage.content).toContain('./overview.html');
    expect(homePage.content).not.toContain('…');
    expect(overview.content).toContain('主要特性');
    expect(renderDocumentationPage(docsTemplate, homePage, documents)).toContain('aria-current="page">文档首页');
    const usage = documents.find(page => page.fileName === 'cli-usage.html')!;
    expect(usage.content).toContain('href="overview.html"');
    expect(usage.content).not.toContain('href="index.html"');
});

test('the changelog is a version timeline that can be filtered', () => {
    const page = documents.find(item => item.fileName === 'changelog.html')!;
    expect(page.content).toContain('data-changelog-filter="feat"');
    expect(page.content).toContain('class="changelog-release"');
    expect(page.content).toContain('data-kind="feat"');
    expect(page.content).toContain('data-kind="fix"');
    expect(page.content).toContain('data-kind="break"');
    expect(page.content).toContain('id="080"');
});

test('MCP deployment pages draw the request path as a diagram', () => {
    for (const fileName of ['mcp-server.html', 'mcp-server-standalone.html']) {
        const page = documents.find(item => item.fileName === fileName)!;
        expect(page.content).toContain('deploy-flow');
        expect(page.content).toContain('zentao mcp-server');
        expect(page.content).not.toContain('──HTTPS──▶');
    }
});

test('documentation shell blocks copy one command and switch install methods', () => {
    const overview = renderDocumentationPage(docsTemplate, documents.find(page => page.fileName === 'overview.html')!, documents);
    expect(overview).toContain('data-install-switch');
    expect(overview).toContain('data-install="bun"');
    expect(overview).toContain('is-alt" data-install-command="bun"');
    expect(overview).toContain('tok-cmd">bun</span> install');
    expect(overview).toContain('data-command');
    expect(overview).not.toContain('# bun install -g zentao-cli');
    const usage = documents.find(page => page.fileName === 'cli-usage.html')!;
    expect(usage.content).toContain('复制这条命令');
    expect(usage.content).toContain('tok-cmd');
    const development = documents.find(page => page.fileName === 'development.html')!;
    expect(development.content).toContain('├── src/');
    expect(development.content).not.toContain('data-install-switch');
});

test('agent readers can fetch each documentation page as Markdown', () => {
    const llms = renderLlmsTxt(documents);
    expect(llms).toContain('[项目概览](./docs/overview.md)');
    expect(llms).toContain('[错误排查](./docs/errors.md)');
    expect(llms).toContain('[命令格式与示例](./docs/command-guide.md):');
    expect(llms).not.toContain('index.md');
    expect(llms).not.toMatch(/: $/m);
    expect(renderDocumentationPage(docsTemplate, documents.find(page => page.fileName === 'errors.html')!, documents)).toContain('data-copy-page');
});

test('documentation search prioritizes client names and exact commands over incidental mentions', () => {
    const find = createDocumentSearch([
        { heading: '示例', title: '使用指南', text: 'Codex MCP 调用 zentao bug list', url: './index.html' },
        { heading: 'zentao bug list', title: '命令查询', text: '获取 Bug 列表', url: './command-explorer.html#action-bug-list' },
        { heading: 'Codex', title: '接入指南', text: '安装 Skill 或接入本地 MCP。', url: '../index.html?agent=codex#agents' },
    ]);
    expect(find(' Codex   MCP ')[0]!.entry.heading).toBe('Codex');
    expect(find('bug LIST')[0]!.entry.heading).toBe('zentao bug list');
    expect(find('获取 列表')).toHaveLength(1);
    expect(find(' ')).toEqual([]);
    expect(find('unknown phrase')).toEqual([]);
});

test('everyday wording finds the command, guide or error code people are after', () => {
    const expected = {
        登录: 'zentao login', 新建bug: 'zentao bug create', '提 bug': 'zentao bug create', 创建Bug: 'zentao bug create',
        怎么修改任务: 'zentao task update', 关闭需求: 'zentao story close', 上传附件: 'zentao file create',
        'bug list': 'zentao bug list', 我的任务: 'zentao my tasks',
        部署mcp: '部署 MCP', codex: 'Codex', 安装cli: '安装 CLI', 1006: 'E1006', e5001: 'E5001',
    };
    for (const [query, heading] of Object.entries(expected))
        expect(searchSite(query)[0]?.entry.heading, query).toBe(heading as string);
    expect(searchSite('超时').map(({ entry }) => entry.heading).slice(0, 2)).toContain('E5001');
});

test('search groups contributor notes last unless they are what was asked for, one result per release', () => {
    const groups = (query: string) => groupMatches(searchSite(query)).map(({ kind }) => kind);
    expect(groups('登录')[0]).toBe('command');
    expect(groups('登录').at(-1)).toBe('project');
    expect(groups('1006')[0]).toBe('error');
    expect(groups('更新日志')[0]).toBe('project');
    const releases = documents.find(page => page.fileName === 'changelog.html')!;
    expect(releases.search).toHaveLength(1 + releases.headings.filter(heading => heading.level === 2).length);
    expect(releases.search.every(entry => entry.kind === 'project')).toBe(true);
});

test('a query with no complete match offers partial ones and says so', () => {
    const results = searchSite('bug 蓝色火星');
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(({ partial }) => partial)).toBe(true);
    expect(searchSite('bug list').some(({ partial }) => partial)).toBe(false);
    expect(searchSite('xyzzy')).toEqual([]);
});

test('every search result points at an existing page and anchor', () => {
    const template = docsTemplate;
    const pages = new Map(documents.map(page => [page.fileName, renderDocumentationPage(template, page, documents)]));
    pages.set('command-explorer.html', '');
    const commands = new Set(readCommandReference(reference).entries.map(({ id }) => id));
    for (const { url } of buildSearchIndex(documents, reference)) {
        const [path, anchor] = url.split('#') as [string, string | undefined];
        if (path.startsWith('../index.html')) {
            expect(home, url).toContain(`id="${anchor}"`);
            continue;
        }
        const page = pages.get(path.slice(2));
        expect(page, url).toBeDefined();
        if (path === './command-explorer.html') expect(commands.has(anchor!), url).toBe(true);
        else if (anchor) expect(page!.includes(`id="${anchor}"`), url).toBe(true);
    }
});

test('search excerpts show the command purpose or the matching parameter without repeating the heading', () => {
    const entry: SearchEntry = {
        kind: 'command', heading: 'zentao product get', title: '命令查询', url: './command-explorer.html#action-product-get',
        summary: '获取产品详情',
        text: 'zentao product get Usage: zentao product get [options] [target] 获取产品详情（最低版本：22.0） Arguments: target 产品编号 Options: --product-id <value> 产品编号',
    };
    expect(searchExcerpt(entry, ['product', 'get'])).toBe('获取产品详情');
    expect(searchExcerpt(entry, ['product', '--product-id'])).toBe('--product-id <value> 产品编号');
    const list = { ...entry, text: 'Options: --filters <value> 搜索条件 --filter <expr> 本地过滤 --search <keywords> 本地搜索' };
    expect(searchExcerpt(list, ['--filter'])).toBe('--filter <expr> 本地过滤');
    const guide: SearchEntry = { heading: '超时', title: '错误排查', url: './errors.html#超时', text: '超时 请检查网络连接' };
    expect(searchExcerpt(guide, ['超时'])).toBe('请检查网络连接');
});
