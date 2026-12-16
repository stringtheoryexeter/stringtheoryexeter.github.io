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

const INK = '#1a1a1a';
const PAPER = '#f8f8f8';
const YELLOW = '#ffee44';

// The logo inside a circle of radius 100, the same shapes as images/logo.svg
const LETTERS = new Path2D('M-73-38H110V-20H10V38H-6V-20H-65V-7H-30L-22 1V30L-30 38H-81V22H-38V9H-73L-81 1V-30Z');
const BARS = new Path2D('M49-5.75H110V7.75H49ZM49 23.25H110V36.75H49Z');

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

// The well: where the ball sits and how big everything around it is
const well = { x: 0, y: 0, size: 1, radius: 1, depth: 0, pinch: 0 };

// The ball's height: 0 is the flat string bed, above 0 is sunk in, below 0 is in the air
const ball = { z: 1, speed: 0, turn: 0 };
const GRAVITY = 60;
const stiffness = () => GRAVITY * (tension / 52) ** 2;
const restingDepth = () => GRAVITY / stiffness();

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
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    // Narrow: below the button, in the space the hero's bottom padding leaves. Wide: right of the title
    const narrow = width < 769;
    well.size = narrow ? Math.min(width * 0.78, 352) : Math.min(width * 0.46, height * 0.88, 700);
    well.x = width * (narrow ? 0.58 : 0.78);
    well.y = narrow
        ? content.offsetTop + content.offsetHeight + well.size * 0.28
        : (height - 62) / 2 - well.size * 0.13;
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
    { color: INK, reach: 0.36 },
    { color: YELLOW, reach: 0.26 }
];

function paintAt(x, y) {
    const distance = Math.hypot(x - well.x, y - well.y) / well.size;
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
    const radius = well.size * 0.157;
    const air = Math.min(0, ball.z);
    return {
        x: well.x,
        y: well.y + well.depth - radius * 0.8 + air * well.size * 0.25,
        radius: radius * (1 - air * 0.07)
    };
}

function drawBall() {
    const { x, y, radius } = ballPosition();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ball.turn);
    ctx.scale(radius / 100, radius / 100);
    ctx.beginPath();
    ctx.arc(0, 0, 100, 0, 2 * Math.PI);
    // A thin light rim keeps the logo's yellow bars apart from the yellow strings
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = PAPER;
    ctx.fill(LETTERS);
    ctx.fillStyle = YELLOW;
    ctx.fill(BARS);
    ctx.restore();
}

// Gravity pulls the ball down; once it touches, the strings push back like a spring
function moveBall(seconds) {
    if (reducedMotion.matches) {
        ball.z = restingDepth();
        return false;
    }
    const steps = 4;
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
        const touching = ball.z > 0;
        const push = touching ? stiffness() * ball.z + 1.7 * ball.speed : 0;
        ball.speed += (GRAVITY - push) * dt;
        ball.z += ball.speed * dt;
        if (!touching && ball.z > 0 && ball.speed > 4) twang(ball.speed);
    }
    // It spins in the air, then settles with the logo upright
    const upright = Math.round(ball.turn / (2 * Math.PI)) * 2 * Math.PI;
    if (ball.z < 0) ball.turn += seconds * 3;
    else ball.turn += (upright - ball.turn) * Math.min(1, seconds * 7);
    return Math.abs(ball.turn - upright) > 0.003 || Math.abs(ball.speed) > 0.02 || Math.abs(ball.z - restingDepth()) > 0.003;
}

function draw(now) {
    frame = 0;
    const seconds = Math.min(0.04, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    let moving = moveBall(seconds);
    mains.concat(crosses).forEach(string => {
        if (update(string, now)) moving = true;
    });

    // Strings only stretch so far, so the well deepens less and less
    well.depth = well.size * 0.36 * Math.tanh(Math.max(0, ball.z) / 0.95);
    well.pinch = Math.min(0.46, well.depth / well.size * 1.5);

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawStrings();
    drawBall();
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
    if (ball.z > 0) ball.speed += 0.9;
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
    ball.z = -(well.y + well.size * 0.2) / (well.size * 0.25);
    ball.z = Math.max(-3.2, ball.z);
    ball.speed = 0;
    requestDraw();
}

// Pull any string the pointer crosses, then let go once it is stretched too far
let last = null;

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
    return Math.hypot(point.x - x, point.y - y) < radius * 1.15;
};

if (!reducedMotion.matches) {
    hero.addEventListener('pointermove', (event) => {
        const point = pointIn(event);
        canvas.style.cursor = onBall(point) ? 'pointer' : '';
        if (last) {
            pull(mains, last.x, point.x, point.y, height);
            pull(crosses, last.y, point.y, point.x, width);
            requestDraw();
        }
        last = point;
    });
    ['pointerleave', 'pointerup', 'pointercancel'].forEach(type => hero.addEventListener(type, letGo));

    // Tap the ball to send it back up
    canvas.addEventListener('pointerdown', (event) => {
        if (!onBall(pointIn(event)) || ball.z < 0) return;
        ball.speed = -24;
        requestDraw();
    });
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

// A short ping whose pitch rises with the square root of the tension, as on a real string
function ping(index) {
    if (!soundOn || performance.now() - lastPing < 35) return;
    lastPing = performance.now();
    const pitch = 330 * Math.sqrt(tension / 52) * NOTES[index % 5] * (1 + Math.floor(index / 5) % 2);
    const now = audio.currentTime;
    [[1, 0.12], [2.76, 0.03]].forEach(([ratio, volume]) => {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.type = 'triangle';
        tone.frequency.value = pitch * ratio;
        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        tone.connect(gain).connect(audio.destination);
        tone.start(now);
        tone.stop(now + 0.5);
    });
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
