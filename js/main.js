const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- Navigation ---------- */

const navLinks = document.querySelectorAll('.nav-links a');

// A section is current while it crosses the middle of the screen
const navObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        navLinks.forEach(link => {
            const current = link.getAttribute('href') === `#${entry.target.id}`;
            link.classList.toggle('active', current);
            if (current) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        });
    });
}, { rootMargin: '-49% 0px -49% 0px' });

document.querySelectorAll('section[id]').forEach(section => navObserver.observe(section));

// The ball on the bar follows the scroll position
const navBall = document.querySelector('.nav-ball');

function moveNavBall() {
    const distance = document.documentElement.scrollHeight - window.innerHeight;
    const progress = distance > 0 ? Math.min(1, Math.max(0, window.scrollY / distance)) : 0;
    navBall.style.setProperty('--scroll', progress.toFixed(4));
}

window.addEventListener('scroll', moveNavBall, { passive: true });
window.addEventListener('resize', moveNavBall);
moveNavBall();

/* ---------- Fade-ins ---------- */

const fadeInObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            fadeInObserver.unobserve(entry.target);
        }
    });
}, { threshold: 0.1 });

document.querySelectorAll('.fade-in').forEach(element => fadeInObserver.observe(element));

/* ---------- String bed ---------- */

// A heavy ball sinks into the strings and bends them, the way mass bends space
const hero = document.querySelector('.hero');
const content = document.querySelector('.hero-content');
const canvas = document.querySelector('.string-bed');
const ctx = canvas.getContext('2d');
// The ball has its own layer, so it can fly in front of the title
const airCanvas = document.querySelector('.ball-layer');
const air = airCanvas.getContext('2d');

const INK = '#1a1a1a';
const PAPER = '#f8f8f8';
const RED = '#ff4444';
const BLUE = '#4444ff';
const YELLOW = '#ffee44';
const BLOND = '#ffb43a';

let width = 0;
let height = 0;
let scale = 1;
let gap = 24;
let mains = [];
let crosses = [];
let tension = 52;
let frame = 0;
let lastFrame = 0;
let heroVisible = true;
let last = null; // where the pointer was

// The well: the dent in the strings. Its size is the unit of length for everything below
const well = { x: 0, y: 0, size: 1, radius: 1, depth: 0, speed: 0, pinch: 0 };
// Where the stencil is painted, and where the ball rolls back to
const home = { x: 0, y: 0 };

// y is the ball's height: 0 touches the flat strings, above 0 is sunk in, below 0 is in the air.
// sink is how far its weight has settled into the strings, and stir how much bounce it has left
// hair: which way the mullet blows, from 1 (hanging down) to -2.4 (straight up)
const RADIUS = 0.14;
const ball = {
    x: 0, y: 0, vx: 0, vy: 0, turn: 0, spin: 0, sink: 0, push: 0, stir: 0,
    squash: 0, squashSpeed: 0, hair: 1, held: null, turned: 0, dizzyUntil: 0, blinkUntil: 0
};
const wig = { off: false, x: 0, y: 0, speed: 0, time: 0 };
const rally = { on: false, hits: 0, bounces: 0, best: 0 };

// Tighter strings are stiffer, sag less and give the ball less energy back
const GRAVITY = 5;
const stiffness = () => 80 * (tension / 52) ** 1.5;
const restingDepth = () => 0.25 * 52 / tension;
const bounciness = () => 0.8 - (tension - 40) * 0.005;

// Each string: rest position, pull offset while held, and the vibration after release
const makeStrings = (length) =>
    Array.from({ length: Math.ceil(length / gap) }, (_, i) => ({
        rest: gap / 2 + i * gap, at: 0.5, held: 0, amp: 0, start: 0, shift: 0
    }));

function resize() {
    const box = hero.getBoundingClientRect();
    if (box.width === width && box.height === height) return;
    width = box.width;
    height = box.height;
    scale = Math.min(window.devicePixelRatio || 1, 2);
    [canvas, airCanvas].forEach(layer => {
        layer.width = Math.round(width * scale);
        layer.height = Math.round(height * scale);
    });

    // Narrow: below the button, in the space the hero's bottom padding leaves. Wide: right of the title
    const narrow = width < 769;
    well.size = narrow ? Math.min(width * 0.78, 352) : Math.min(width * 0.46, height * 0.88, 700);
    home.x = width * (narrow ? 0.58 : 0.78);
    home.y = narrow
        ? content.offsetTop + content.offsetHeight + well.size * 0.28
        : (height - 62) * 0.55;
    well.x = home.x;
    well.y = home.y;
    if (!ball.held) ball.x = home.x / well.size;
    well.radius = well.size * 0.29;
    gap = narrow ? 16 : 24;
    mains = makeStrings(width);
    crosses = makeStrings(height);
    requestDraw();
}

// Where a point on the flat bed ends up once the ball has pushed the strings down
function warp(x, y) {
    const dx = x - well.x;
    const dy = y - well.y;
    const pull = Math.exp(-(dx * dx + dy * dy * 1.3) / (well.radius * well.radius));
    return [x - dx * well.pinch * pull, y + well.depth * pull];
}

// How far a plucked string is from rest at position s (0-1) along its length
function bend(string, s) {
    if (!string.shift) return 0;
    const x = s < string.at ? s / string.at : (1 - s) / (1 - string.at);
    return string.shift * Math.sin(Math.max(0, x) * Math.PI / 2) ** 3;
}

// Work out how far a string is pulled right now; returns true while it still needs drawing
function update(string, now) {
    if (string.held) {
        string.shift = string.held;
        return false;
    }
    const t = (now - string.start) / 1000;
    const size = string.amp * Math.exp(-t * 3.2);
    if (Math.abs(size) < 0.3) string.amp = 0;
    string.shift = !string.amp || t < 0 ? 0 : size * Math.cos(t * 62 * Math.sqrt(tension / 52));
    return string.amp !== 0;
}

/* Drawing. The paint belongs to the strings, so it stretches with them:
   every piece of string is sorted by how far from the well it sits on the flat bed. */

const PAINTS = [
    { color: INK, reach: Infinity },
    { color: YELLOW, reach: 0.36 },
    { color: INK, reach: 0.3 }
];

function paintAt(x, y) {
    const distance = Math.hypot(x - home.x, y - home.y) / well.size;
    return distance < PAINTS[2].reach ? 2 : distance < PAINTS[1].reach ? 1 : 0;
}

// Adds one string to the paths, with extra points where it curves around the ball
function traceString(paths, string, length, span, point) {
    const s = string.rest;
    const near = Math.abs(s - span.across) < well.radius * 2.6;
    let from = 0;
    let previous = warp(...point(s + bend(string, 0), 0));
    let paint = -1;
    while (from < length) {
        const curved = near && Math.abs(from - span.along) < well.radius * 2.6;
        const to = Math.min(length, from + (curved ? gap / 4 : gap));
        const next = warp(...point(s + bend(string, to / length), to));
        const current = paintAt(...point(s, (from + to) / 2));
        if (current !== paint) paths[current].moveTo(...previous);
        paths[current].lineTo(...next);
        paint = current;
        previous = next;
        from = to;
    }
}

function drawStrings() {
    const newPaths = () => PAINTS.map(() => new Path2D());
    const mainPaths = newPaths();
    const crossPaths = newPaths();
    const overPaths = newPaths();
    mains.forEach(main => traceString(mainPaths, main, height, { across: well.x, along: well.y }, (s, along) => [s, along]));
    crosses.forEach(cross => traceString(crossPaths, cross, width, { across: well.y, along: well.x }, (s, along) => [along, s]));

    // Every other crossing, the main goes over the cross: that makes the weave
    mains.forEach((main, i) => crosses.forEach((cross, j) => {
        if ((i + j) % 2 === 0) return;
        const x = main.rest + bend(main, cross.rest / height);
        const y = cross.rest + bend(cross, main.rest / width);
        const path = overPaths[paintAt(main.rest, cross.rest)];
        path.moveTo(...warp(x, y - gap * 0.3));
        path.lineTo(...warp(x, y + gap * 0.3));
    }));

    const bare = width < 769 ? 1.1 : 1.4;
    const painted = gap * 0.36;
    [mainPaths, crossPaths, overPaths].forEach((paths, level) => {
        if (level) {
            // Thin gaps beside the upper string keep the weave readable
            ctx.globalCompositeOperation = 'destination-out';
            paths.forEach((path, i) => {
                ctx.lineWidth = i ? painted + 2.5 : bare + 4;
                ctx.stroke(path);
            });
            ctx.globalCompositeOperation = 'source-over';
        }
        paths.forEach((path, i) => {
            ctx.strokeStyle = PAINTS[i].color;
            ctx.lineWidth = i ? painted : bare;
            ctx.stroke(path);
        });
    });
}

function ballPosition() {
    return {
        x: ball.x * well.size,
        y: well.y + (ball.y - RADIUS * 0.8) * well.size,
        radius: RADIUS * well.size
    };
}

// What the ball thinks of its situation
function mood(now) {
    if (ball.held) return ball.y > 0.1 ? 'tense' : 'held';
    if (wig.off) return 'bald';
    if (ball.y > 0 && ball.stir > 1.1) return 'ouch';
    if (rally.on && rally.hits >= 10) return 'cool';
    if (ball.y < -0.1 || (ball.y < 0 && Math.abs(ball.vy) > 0.9)) return ball.vy > 0 ? 'scream' : 'whee';
    if (now < ball.dizzyUntil) return 'dizzy';
    if (tension < 47) return 'comfy';
    return tension > 57 ? 'tense' : 'smug';
}

// One line of the drawing, in units where the ball's radius is 100
function line(path, color = INK, size = 9, fill = '') {
    const shape = new Path2D(path);
    if (fill) {
        air.fillStyle = fill;
        air.fill(shape);
    }
    air.strokeStyle = color;
    air.lineWidth = size;
    air.stroke(shape);
}

// Spiky on top, long at the back. Each lock: [where it grows in degrees, length, width]
const LOCKS = [
    [128, 92, 30], [52, 92, 30], [146, 112, 30], [34, 112, 30], [164, 118, 30], [16, 118, 30], [182, 100, 28], [-2, 100, 28],
    [201, 52, 24], [-21, 52, 24], [219, 60, 24], [-39, 56, 24], [237, 54, 24], [-57, 62, 24], [255, 64, 24], [-75, 54, 24], [271, 62, 22]
];

function drawHair(turn, hair) {
    const locks = LOCKS.map(([angle, length, width]) => {
        const a = angle * Math.PI / 180;
        const [x, y] = [Math.cos(a), Math.sin(a)];
        // Long locks hang or fly; the short ones mostly stand up by themselves
        const long = length > 80;
        const blow = hair * length * (long ? 0.62 : 0.12);
        const [bx, by] = [blow * Math.sin(turn), blow * Math.cos(turn)];
        const reach = 88 + length * (long ? 0.42 : 1);
        const [tipX, tipY] = [x * reach + bx, y * reach + by];
        const [midX, midY] = [x * (92 + length * 0.4) + bx * 0.25, y * (92 + length * 0.4) + by * 0.25];
        const [sideX, sideY] = [-y * width, x * width];
        return `M${x * 80 + sideX} ${y * 80 + sideY}Q${midX + sideX * 0.6} ${midY + sideY * 0.6} ${tipX} ${tipY}`
            + `Q${midX - sideX * 0.6} ${midY - sideY * 0.6} ${x * 80 - sideX} ${y * 80 - sideY}Z`;
    });
    // All outlines first, so the locks join into one head of hair
    locks.forEach(lock => line(lock, INK, 22));
    locks.forEach(lock => line(lock, '#d98a1e', 4, BLOND));
}

const MOUTHS = {
    scream: () => line('M0 26C27 26 31 48 27 65C22 88-22 88-27 65C-31 48-27 26 0 26Z', INK, 8, RED),
    whee: () => line('M-42 30Q0 42 42 30Q38 78 0 78T-42 30Z', INK, 8, RED),
    ouch: () => line('M-34 56Q-22 40-11 54T11 54T34 52'),
    dizzy: () => {
        line('M-34 46Q-18 34-2 47T34 45');
        line('M6 48V64Q16 76 26 63V46', INK, 7, RED);
    },
    comfy: () => line('M-34 40Q0 70 34 40'),
    smug: () => line('M-26 52Q12 58 37 34M30 29Q41 30 43 40'),
    held: () => line('M0 38C13 38 15 60 0 60S-13 38 0 38Z', INK, 7, RED),
    bald: () => line('M-24 54Q-12 42 0 52T24 48'),
    cool: () => line('M-30 42Q8 66 40 30'),
    tense: () => {
        line('M-38 36H38V62H-38Z', INK, 8, PAPER);
        line('M-38 49H38M-19 36V62M0 36V62M19 36V62', INK, 5);
    }
};

function drawFace(now) {
    const feeling = mood(now);
    const blinking = now < ball.blinkUntil && ball.y > 0;
    const wide = ['scream', 'tense', 'held', 'bald'].includes(feeling);

    // The pupils follow the pointer, wherever the head is turned
    let look = [0, 3];
    if (last) {
        const { x, y, radius } = ballPosition();
        const angle = Math.atan2(last.y - y, last.x - x) - ball.turn;
        const far = Math.min(1, Math.hypot(last.x - x, last.y - y) / radius) * 8;
        look = [Math.cos(angle) * far, Math.sin(angle) * far];
    }

    if (feeling === 'cool') {
        line('M-96 -22H96', INK, 10);
        line('M-60 -24H-5L-10 2Q-14 14-28 14H-40Q-52 14-55 2ZM5 -24H60L55 2Q52 14 40 14H28Q14 14 10 2Z', INK, 8, INK);
        line('M-46 -12L-36 2M19 -12L29 2', PAPER, 6);
    } else [-1, 1].forEach(side => {
        const x = side * 29;
        if (feeling === 'ouch') return line(`M${x + side * 15} -19L${x - side * 13} -5L${x + side * 15} 9`);
        if (feeling === 'dizzy') return line(`M${x - 14} -19L${x + 14} 9M${x + 14} -19L${x - 14} 9`);
        if (feeling === 'whee' || blinking) return line(`M${x - 17} 1Q${x} -21 ${x + 17} 1`);
        air.beginPath();
        air.arc(x, -5, wide ? 25 : 21, 0, 2 * Math.PI);
        air.fillStyle = '#ffffff';
        air.fill();
        air.strokeStyle = INK;
        air.lineWidth = 8;
        air.stroke();
        air.beginPath();
        air.arc(x + look[0], -5 + look[1], wide ? 7 : 10, 0, 2 * Math.PI);
        air.fillStyle = INK;
        air.fill();
        // Heavy eyelids when the strings are soft, one when it is feeling smug
        if (feeling === 'comfy' || (feeling === 'smug' && side < 0)) {
            line(`M${x - 21} -5A21 21 0 0 1 ${x + 21} -5Z`, INK, 8, YELLOW);
        }
    });
    MOUTHS[feeling]();
    if (feeling === 'tense') line('M72 -12Q88 10 72 14Q56 10 72 -12Z', INK, 6, '#9ad4ff');
}

// The mullet on its own, with the lining showing
function drawWig() {
    const radius = RADIUS * well.size;
    air.save();
    air.lineCap = 'round';
    air.lineJoin = 'round';
    air.translate(wig.x * well.size, well.y + (wig.y - RADIUS * 0.8) * well.size);
    air.scale(radius / 100, radius / 100);
    air.rotate(Math.sin(wig.time * 5) * 0.35);
    drawHair(0, Math.max(-1.6, Math.min(1, 0.4 - wig.speed)));
    line('M0 -82A82 82 0 0 1 82 0Q70 -40 0 -44Q-70 -40-82 0A82 82 0 0 1 0 -82Z', INK, 8, '#8a5312');
    air.restore();
}

function drawBall(now) {
    const { x, y, radius } = ballPosition();

    // Out of sight above the window: point at it
    if (y < -radius * 1.5) {
        air.beginPath();
        air.moveTo(x, 10);
        air.lineTo(x - 16, 34);
        air.lineTo(x + 16, 34);
        air.closePath();
        air.fillStyle = YELLOW;
        air.strokeStyle = INK;
        air.lineWidth = 4;
        air.fill();
        air.stroke();
    }

    if (wig.off) drawWig();
    air.save();
    air.lineCap = 'round';
    air.lineJoin = 'round';
    // Flat on impact, long in the air, always the same volume
    air.translate(x, y + radius * Math.max(0, ball.squash));
    air.scale(radius / 100 * (1 + ball.squash), radius / 100 / (1 + ball.squash));
    air.rotate(ball.turn);
    if (!wig.off) drawHair(ball.turn, ball.hair);
    air.beginPath();
    air.arc(0, 0, 100, 0, 2 * Math.PI);
    air.fillStyle = YELLOW;
    air.fill();
    air.save();
    air.clip();
    line('M-84 -8Q-50 40-72 90M84 -8Q50 40 72 90', PAPER, 9);
    line('M-110 -50Q0 -78 110 -50V-22Q0 -48-110 -22Z', INK, 8, PAPER);
    line('M-110 -41Q0 -68 110 -41', RED, 7);
    line('M-110 -31Q0 -58 110 -31', BLUE, 7);
    air.restore();
    air.beginPath();
    air.arc(0, 0, 100, 0, 2 * Math.PI);
    air.strokeStyle = INK;
    air.lineWidth = 12;
    air.stroke();
    if (wig.off) {
        // One brave hair, and a shine
        line('M4 -100Q-4 -128 12 -132T14 -116', INK, 6);
        line('M34 -84Q50 -76 60 -64', '#ffffff', 8);
    }
    drawFace(now);
    air.restore();
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// One small step of the ball's flight or its contact with the strings
function stepBall(dt) {
    const wasTouching = ball.y > 0;
    const speed = Math.hypot(ball.vx, ball.vy);
    const gravity = GRAVITY * (1 + (rally.on ? Math.min(rally.hits, 20) * 0.02 : 0));

    // Air: drag slows it, and spin curves the flight (the Magnus effect)
    let ax = -0.05 * ball.vx * speed - 0.03 * ball.spin * ball.vy;
    let ay = gravity - 0.05 * ball.vy * speed + 0.03 * ball.spin * ball.vx;
    ball.push = 0;

    if (wasTouching) {
        // The strings push back harder the further they stretch, and lose some energy
        const stretch = ball.y - ball.sink;
        const loss = -Math.log(bounciness()) / Math.PI;
        ball.push = Math.max(0, stiffness() * stretch + 700 * stretch ** 3 + 2 * loss * Math.sqrt(stiffness()) * ball.vy);
        ay = gravity - ball.push;

        // Near zero once there is not enough bounce left to take off again
        ball.stir = Math.hypot(ball.vx, ball.vy, Math.sqrt(stiffness()) * (stretch - GRAVITY / stiffness()));
        const calm = Math.exp(-((ball.stir / 0.6) ** 4));
        ay -= 5 * calm * ball.vy;

        // Friction: a spinning ball grips the strings and kicks sideways
        const slip = ball.vx - ball.spin * RADIUS;
        const grip = clamp(slip * 14, -0.5 * ball.push, 0.5 * ball.push);
        ax = -grip * (1 - calm);
        ball.spin += grip / (0.55 * RADIUS) * dt * (1 - calm);

        // Once it slows down its weight settles in, it rolls home and turns its face up
        ball.sink += (restingDepth() - GRAVITY / stiffness() - ball.sink) * 4 * calm * dt;
        ax += (home.x / well.size - ball.x) * (3 + 6 * calm) - ball.vx * 4 * calm;
        const upright = Math.round(ball.turn / (2 * Math.PI)) * 2 * Math.PI;
        ball.spin += ((upright - ball.turn) * 60 - ball.spin * 11) * calm * dt;
        // It can also die in the strings without a second bounce
        if (rally.on && ball.sink > restingDepth() * 0.4) endRally('Stuck in the strings!');
    } else {
        ball.sink *= Math.exp(-dt * 9);
    }

    ball.vx += ax * dt;
    ball.vy += ay * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.turn += ball.spin * dt;
    ball.turned += Math.abs(ball.spin) * dt;

    // The sides of the window are walls
    const right = width / well.size - RADIUS;
    if (ball.x < RADIUS || ball.x > right) {
        ball.x = clamp(ball.x, RADIUS, right);
        ball.vx *= -0.72;
        ball.spin *= -0.5;
    }

    if (!wasTouching && ball.y > 0) land();
}

// While it is held, the ball follows the pointer and remembers how fast it is going
function carryBall(seconds) {
    const x = clamp(ball.held.x, RADIUS, width / well.size - RADIUS);
    const y = Math.min(0.46, ball.held.y);
    const follow = Math.min(1, seconds * 24);
    const [dx, dy] = [(x - ball.x) * follow, (y - ball.y) * follow];
    ball.x += dx;
    ball.y += dy;
    if (seconds > 0) {
        ball.vx += (dx / seconds - ball.vx) * 0.5;
        ball.vy += (dy / seconds - ball.vy) * 0.5;
    }
    ball.sink = 0;
    ball.push = 0;
    ball.turn += (Math.round(ball.turn / (2 * Math.PI)) * 2 * Math.PI + clamp(ball.vx * 0.12, -0.5, 0.5) - ball.turn) * follow * 0.5;
}

// Moves everything on by one frame; returns false once it has all come to rest
function moveBall(seconds) {
    if (reducedMotion.matches) {
        ball.y = restingDepth();
        well.depth = ball.y * well.size;
        return false;
    }
    if (ball.held) carryBall(seconds);
    const steps = Math.max(1, Math.ceil(seconds * 480));
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
        if (!ball.held) stepBall(dt);

        // The strings follow the ball down, and quiver after it leaves
        if (ball.y > 0) {
            well.x = ball.x * well.size;
            well.depth = ball.y * well.size;
            well.speed = ball.vy * well.size;
        } else {
            well.speed += (-1100 * well.depth - 8 * well.speed) * dt;
            well.depth += well.speed * dt;
        }

        // The ball is rubber: it squashes, then wobbles back into shape
        const squash = ball.y > 0 && !ball.held
            ? Math.min(0.3, Math.max(0, ball.push - GRAVITY) / 85)
            : -Math.min(0.12, Math.abs(ball.vy) * 0.035);
        ball.squashSpeed += ((squash - ball.squash) * 1000 - ball.squashSpeed * 17) * dt;
        ball.squash += ball.squashSpeed * dt;
    }

    // The hair trails behind the movement
    const blow = clamp(1 - ball.vy * 1.4, -2.4, 1.3);
    ball.hair += (blow - ball.hair) * Math.min(1, seconds * 11);
    if (wig.off) moveWig(seconds);

    const upright = Math.round(ball.turn / (2 * Math.PI)) * 2 * Math.PI;
    return Boolean(ball.held) || wig.off || ball.y < 0
        || Math.abs(ball.vy) > 0.004 || Math.abs(ball.vx) > 0.004 || Math.abs(ball.spin) > 0.02
        || Math.abs(ball.push - GRAVITY) > 0.03 || Math.abs(ball.turn - upright) > 0.005
        || Math.abs(ball.x - home.x / well.size) > 0.003 || Math.abs(ball.hair - blow) > 0.01;
}

/* The rare one: the mullet is a wig */

function loseWig() {
    if (wig.off || reducedMotion.matches) return;
    Object.assign(wig, { off: true, x: ball.x, y: ball.y, speed: Math.min(0, ball.vy) - 2.6, time: 0 });
    requestDraw();
}

// Hair is light: it flies up, floats down and lands back on its owner
function moveWig(seconds) {
    wig.time += seconds;
    wig.speed += (GRAVITY * 0.5 - wig.speed * 3.2) * seconds;
    wig.y += wig.speed * seconds;
    wig.x += (ball.x - wig.x) * Math.min(1, seconds * (1 + wig.time * 2));
    if (wig.time > 0.8 && ball.vy > -0.1 && wig.y >= ball.y && Math.abs(wig.x - ball.x) < RADIUS) wig.off = false;
}

/* The rally: keep hitting the ball, it may bounce once in between */

const score = document.querySelector('.rally');

try {
    rally.best = Number(localStorage.getItem('best-rally')) || 0;
} catch { /* No storage: the record lasts until the page closes */ }

function showScore(title, text) {
    score.querySelector('b').textContent = title;
    score.querySelector('span').textContent = text;
}

const invite = () => showScore('Tap the ball', rally.best ? `Your best rally: ${rally.best}` : 'One bounce allowed. Or grab it and throw it.');

function hitBall(point) {
    const { x, radius } = ballPosition();
    const side = clamp((point.x - x) / radius, -1, 1);
    // High enough to be a challenge, low enough to stay in the window
    const top = clamp(well.y / well.size - 0.28, 0.4, 1);
    const centre = home.x / well.size - ball.x;
    ball.held = null;
    ball.vy = -Math.sqrt(2 * GRAVITY * (top + Math.max(0, ball.y) * 0.5 + Math.min(0, ball.y) * 0.6));
    ball.vx = -side * 0.9 + centre * 0.5 + (Math.random() - 0.5) * 0.5;
    ball.spin = -side * 13;
    ball.y = Math.min(ball.y, 0);
    rally.hits = rally.on ? rally.hits + 1 : 1;
    rally.on = true;
    rally.bounces = 0;
    if (rally.hits === 1) ball.turned = 0;
    showScore(`Rally ${rally.hits}`, rally.hits >= 10 ? 'Too cool for this court' : 'One bounce allowed');
    if (Math.random() < 1 / 15) loseWig();
    ping(rally.hits);
    requestDraw();
}

function land() {
    if (ball.vy > 0.5) twang(ball.vy * 6);
    if (!rally.on) return;
    rally.bounces++;
    if (rally.bounces > 1) endRally('Double bounce!');
}

function endRally(reason) {
    rally.on = false;
    if (ball.turned > 25) ball.dizzyUntil = performance.now() + 5500;
    if (!rally.hits) return invite();
    const record = rally.hits > rally.best;
    if (record) {
        rally.best = rally.hits;
        try {
            localStorage.setItem('best-rally', rally.best);
        } catch { /* No storage */ }
    }
    const verdict = rally.hits < 4 ? 'Blame the strings.' : rally.hits < 10 ? 'Not bad at all.' : 'Is that you, Sinner?';
    showScore(reason, `Rally ${rally.hits}, ${record ? 'a new best' : `best ${rally.best}`}. ${verdict}`);
}

function draw(now) {
    frame = 0;
    const seconds = Math.min(0.04, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    let moving = moveBall(seconds);
    mains.concat(crosses).forEach(string => {
        if (update(string, now)) moving = true;
    });

    well.pinch = clamp(well.depth / well.size * 1.5, 0, 0.46);

    [ctx, air].forEach(layer => {
        layer.setTransform(scale, 0, 0, scale, 0, 0);
        layer.clearRect(0, 0, width, height);
    });
    drawStrings();
    drawBall(now);
    if (moving && heroVisible) requestDraw();
}

function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
}

/* Playing with it */

function release(string, amount, index) {
    string.held = 0;
    string.amp = amount;
    string.start = performance.now();
    ping(index);
    // Every pluck shakes the ball a little
    if (ball.y > 0 && !ball.held) ball.vy -= 0.12;
    requestDraw();
}

// The strings around the well shake when the ball lands
function twang(speed) {
    mains.forEach((string, i) => {
        const distance = Math.abs(string.rest - well.x) / well.radius;
        if (string.held || distance > 1.6) return;
        string.at = well.y / height;
        string.amp = Math.min(9, speed * 0.6) * (i % 2 ? 1 : -1) * (1 - distance / 2);
        string.start = performance.now();
    });
    ping(Math.round(speed));
}

function dropBall() {
    if (reducedMotion.matches) return;
    // Starts just above the window
    Object.assign(ball, {
        x: home.x / well.size, y: Math.max(-1.1, -home.y / well.size - 0.1), vx: 0, vy: 0, turn: 0, spin: 0, sink: 0, hair: -1, held: null
    });
    wig.off = false;
    rally.on = false;
    invite();
    requestDraw();
}

// Pull any string the pointer crosses, then let go once it is stretched too far

function pull(strings, from, to, along, length) {
    const reach = 22 * Math.sqrt(52 / tension);
    strings.forEach((string, i) => {
        const offset = to - string.rest;
        const crossed = (from < string.rest) !== (to < string.rest);
        if (!string.held && !crossed) return;
        string.at = Math.min(0.95, Math.max(0.05, along / length));
        if (Math.abs(offset) > reach) release(string, Math.sign(offset) * reach, i);
        else string.held = offset || 0.01;
    });
}

function letGo() {
    last = null;
    mains.forEach((string, i) => string.held && release(string, string.held, i));
    crosses.forEach((string, i) => string.held && release(string, string.held, i));
}

const pointIn = (event) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
};

const onBall = (point) => {
    const { x, y, radius } = ballPosition();
    return Math.hypot(point.x - x, point.y - y) < radius * 1.3;
};

// Buttons and links under the ball still work
const canPlay = (event) => !event.target.closest('a, button, input, label') && onBall(pointIn(event));

const hold = (point) => ({
    x: (point.x - ball.grab.x) / well.size,
    y: (point.y - ball.grab.y - well.y) / well.size + RADIUS * 0.8
});

if (!reducedMotion.matches) {
    let pressed = null;
    let playing = false;

    hero.addEventListener('pointerdown', (event) => {
        playing = event.isPrimary && !event.button && canPlay(event);
        if (!playing) return;
        const point = pointIn(event);
        last = point;
        // Mid-rally every tap is a hit. Otherwise it could be a tap, a drag or a throw
        if (rally.on) return hitBall(point);
        const { x, y } = ballPosition();
        ball.grab = { x: point.x - x, y: point.y - y };
        ball.held = hold(point);
        pressed = { point, time: performance.now() };
        hero.setPointerCapture(event.pointerId);
        requestDraw();
    });

    // Playing should not select the title or scroll the page. Both events come right after pointerdown
    hero.addEventListener('mousedown', (event) => playing && event.preventDefault());
    hero.addEventListener('touchstart', (event) => playing && event.preventDefault(), { passive: false });

    hero.addEventListener('pointermove', (event) => {
        const point = pointIn(event);
        hero.style.cursor = ball.held ? 'grabbing' : canPlay(event) ? 'grab' : '';
        if (ball.held) {
            ball.held = hold(point);
            requestDraw();
        } else if (last) {
            pull(mains, last.x, point.x, point.y, height);
            pull(crosses, last.y, point.y, point.x, width);
            requestDraw();
        }
        last = point;
    });

    const drop = (event) => {
        if (!ball.held) return;
        const point = pointIn(event);
        const tapped = performance.now() - pressed.time < 220
            && Math.hypot(point.x - pressed.point.x, point.y - pressed.point.y) < 10;
        if (tapped && event.type === 'pointerup') return hitBall(point);
        ball.held = null;
        ball.vx = clamp(ball.vx, -3.5, 3.5);
        ball.vy = clamp(ball.vy, -3.5, 3.5);
        ball.spin = ball.vx * 3;
        // A throw is a serve: the next tap counts
        Object.assign(rally, { on: true, hits: 0, bounces: 0 });
        ball.turned = 0;
        requestDraw();
    };
    ['pointerup', 'pointercancel'].forEach(type => hero.addEventListener(type, drop));
    ['pointerleave', 'pointerup', 'pointercancel'].forEach(type => hero.addEventListener(type, letGo));
}

// It blinks now and then, which takes two frames
if (!reducedMotion.matches) {
    setInterval(() => {
        if (!heroVisible || document.hidden || wig.off) return;
        ball.blinkUntil = performance.now() + 130;
        requestDraw();
        setTimeout(requestDraw, 150);
    }, 4200);
}

new ResizeObserver(resize).observe(hero);
resize();

// The ball drops in every time the hero comes into view, and nothing is drawn while it is away
let seen = false;
new IntersectionObserver(([entry]) => {
    heroVisible = entry.isIntersecting;
    if (heroVisible && !seen) dropBall();
    seen = heroVisible;
}).observe(hero);

/* ---------- Sound (off until asked for) ---------- */

const soundButton = document.getElementById('sound');
const NOTES = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];
let audio = null;
let soundOn = false;
let lastPing = 0;

// A plucked string: its shape runs around a loop and gets duller every time (Karplus-Strong).
// It is made once, at PLUCK_PITCH, and played faster or slower for the other notes
const PLUCK_PITCH = 208;
let pluck = null;

function makePluck() {
    const rate = audio.sampleRate;
    const period = Math.round(rate / PLUCK_PITCH);
    const buffer = audio.createBuffer(1, Math.round(rate * 0.7), rate);
    const data = buffer.getChannelData(0);

    // The string pulled to a point by a soft fingertip, plus a little roughness
    for (let i = 0; i < period; i++) {
        const s = i / period;
        data[i] = (s < 0.22 ? s / 0.22 : (1 - s) / 0.78) - 0.5 + (Math.random() - 0.5) * 0.25;
    }

    let peak = 0;
    for (let i = period; i < data.length; i++) {
        data[i] = 0.95 * (0.5 * data[i - period] + 0.25 * (data[i - period + 1] + data[Math.max(0, i - period - 1)]));
    }
    data.forEach(value => { peak = Math.max(peak, Math.abs(value)); });
    // No click at the start, silence at the end
    data.forEach((value, i) => {
        data[i] = value / peak * Math.min(1, i / (rate * 0.003)) * Math.min(1, (data.length - i) / (rate * 0.1));
    });
    return buffer;
}

// The pitch rises with the square root of the tension, as on a real string
function ping(index) {
    if (!soundOn || performance.now() - lastPing < 35) return;
    lastPing = performance.now();
    pluck = pluck || makePluck();
    const now = audio.currentTime;
    const pitch = Math.sqrt(tension / 52) * NOTES[index % 5];

    const string = audio.createBufferSource();
    const muffle = audio.createBiquadFilter();
    const volume = audio.createGain();
    string.buffer = pluck;
    string.playbackRate.value = pitch;
    muffle.type = 'lowpass';
    muffle.frequency.value = 750;
    muffle.Q.value = 0.5;
    volume.gain.value = 0.35;
    string.connect(muffle).connect(volume).connect(audio.destination);
    string.start(now);

    // The frame of the racket answers with a soft thud
    const thud = audio.createOscillator();
    const fade = audio.createGain();
    thud.frequency.setValueAtTime(150, now);
    thud.frequency.exponentialRampToValueAtTime(75, now + 0.07);
    fade.gain.setValueAtTime(0.0001, now);
    fade.gain.exponentialRampToValueAtTime(0.16, now + 0.004);
    fade.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    thud.connect(fade).connect(audio.destination);
    thud.start(now);
    thud.stop(now + 0.12);
}

soundButton.addEventListener('click', () => {
    soundOn = !soundOn;
    if (soundOn) {
        audio = audio || new AudioContext();
        audio.resume();
        ping(0);
    }
    soundButton.setAttribute('aria-pressed', soundOn);
    soundButton.textContent = soundOn ? 'Sound on' : 'Sound off';
});

/* ---------- Tension slider ---------- */

const slider = document.getElementById('tension');
const book = document.getElementById('book');

// The chosen tension goes into the WhatsApp message
slider.addEventListener('input', () => {
    tension = Number(slider.value);
    document.getElementById('tension-value').textContent = `${tension} lbs`;
    book.textContent = `Book at ${tension} lbs`;
    const message = `Hi! I'd like to book a racket stringing at ${tension} lbs.`;
    book.href = `https://wa.me/447591063463?text=${encodeURIComponent(message)}`;
    // Tighter strings hold the ball higher
    ping(tension);
    requestDraw();
});
