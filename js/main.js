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
const ball = document.querySelector('.nav-ball');

function moveBall() {
    const distance = document.documentElement.scrollHeight - window.innerHeight;
    const progress = distance > 0 ? Math.min(1, Math.max(0, window.scrollY / distance)) : 0;
    ball.style.setProperty('--scroll', progress.toFixed(4));
}

window.addEventListener('scroll', moveBall, { passive: true });
window.addEventListener('resize', moveBall);
moveBall();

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

const hero = document.querySelector('.hero');
const canvas = document.querySelector('.string-bed');
const ctx = canvas.getContext('2d');
const content = document.querySelector('.hero-content');

// Off-screen layers: the bare strings, the same strings thick enough to carry paint, and the logo
const layer = () => document.createElement('canvas').getContext('2d');
const bed = layer();
const paint = layer();
const art = layer();

const INK = '#1a1a1a';
const RED = '#ff4444';
const BLUE = '#4444ff';
const YELLOW = '#ffee44';

let width = 0;
let height = 0;
let scale = 1;
let mains = [];
let crosses = [];
let tension = 52;
let frame = 0;
let logo = { x: 0, y: 0, size: 0 };
let stringsDirty = true;
let heroVisible = true;

// Each string: rest position, pull offset while held, and the vibration after release
const makeStrings = (length, gap) =>
    Array.from({ length: Math.ceil(length / gap) }, (_, i) => ({
        rest: gap / 2 + i * gap, at: 0.5, held: 0, amp: 0, start: 0, shift: 0
    }));

function resize() {
    const box = hero.getBoundingClientRect();
    if (box.width === width && box.height === height) return;
    width = box.width;
    height = box.height;
    scale = Math.min(window.devicePixelRatio || 1, 2);
    const narrow = width < 769;
    // Narrow: below the button, in the space the hero's bottom padding leaves. Wide: right of the title
    const size = narrow ? Math.min(width * 0.78, 352) : Math.min(width * 0.46, height * 0.88, 700);
    logo = narrow
        ? { size, x: width * 0.6, y: content.offsetTop + content.offsetHeight + size * 0.36 }
        : { size, x: width * 0.77, y: (height - 62) / 2 };
    [canvas, bed.canvas].forEach(c => {
        c.width = Math.round(width * scale);
        c.height = Math.round(height * scale);
    });
    [paint.canvas, art.canvas].forEach(c => {
        c.width = c.height = Math.ceil(size * scale);
    });
    const gap = narrow ? 18 : 28;
    stringsDirty = true;
    mains = makeStrings(width, gap);
    crosses = makeStrings(height, gap);
    requestDraw();
}

// How far a string is from rest at position s (0-1) along its length
function bend(string, s) {
    if (!string.shift) return 0;
    const x = s < string.at ? s / string.at : (1 - s) / (1 - string.at);
    return string.shift * Math.sin(Math.max(0, x) * Math.PI / 2) ** 3;
}

// Work out how far a string is pulled right now
function update(string, now) {
    if (string.held) {
        string.shift = string.held;
        return;
    }
    const t = (now - string.start) / 1000;
    const size = string.amp * Math.exp(-t * 3.2);
    if (Math.abs(size) < 0.3) string.amp = 0;
    string.shift = !string.amp || t < 0 ? 0 : size * Math.cos(t * 62 * Math.sqrt(tension / 52));
}

function tracePaths() {
    const mainPath = new Path2D();
    const crossPath = new Path2D();
    const overPath = new Path2D();
    mains.forEach((main, i) => {
        mainPath.moveTo(main.rest, 0);
        crosses.forEach((cross, j) => {
            const x = main.rest + bend(main, cross.rest / height);
            mainPath.lineTo(x, cross.rest);
            // Every other crossing, the main goes over the cross: that makes the weave
            if ((i + j) % 2) {
                const y = cross.rest + bend(cross, main.rest / width);
                overPath.moveTo(x, y - 8);
                overPath.lineTo(x, y + 8);
            }
        });
        mainPath.lineTo(main.rest, height);
    });
    crosses.forEach(cross => {
        crossPath.moveTo(0, cross.rest);
        mains.forEach(main => crossPath.lineTo(main.rest, cross.rest + bend(cross, main.rest / width)));
        crossPath.lineTo(width, cross.rest);
    });
    return { mainPath, crossPath, overPath };
}

// Thin gaps beside the upper string at each crossing make the weave readable
function weave(target, { mainPath, crossPath, overPath }, thickness, gap) {
    target.strokeStyle = INK;
    [[mainPath, false], [crossPath, true], [overPath, true]].forEach(([path, onTop]) => {
        if (onTop) {
            target.globalCompositeOperation = 'destination-out';
            target.lineWidth = thickness + gap;
            target.stroke(path);
            target.globalCompositeOperation = 'source-over';
        }
        target.lineWidth = thickness;
        target.stroke(path);
    });
}

function drawStrings() {
    const paths = tracePaths();
    const narrow = width < 769;
    bed.setTransform(scale, 0, 0, scale, 0, 0);
    bed.clearRect(0, 0, width, height);
    weave(bed, paths, narrow ? 1.1 : 1.4, 4);

    const { x, y, size } = logo;
    paint.setTransform(scale, 0, 0, scale, (size / 2 - x) * scale, (size / 2 - y) * scale);
    paint.clearRect(x - size / 2, y - size / 2, size, size);
    weave(paint, paths, narrow ? 10 : 14, 2.5);
}

// The logo: a tennis ball for a nucleus with three strings in orbit around it
const ORBITS = [
    { angle: Math.PI / 2, color: RED, ball: 0.4 },
    { angle: Math.PI * 5 / 6, color: BLUE, ball: 2.6 },
    { angle: Math.PI / 6, color: INK, ball: 4.7 }
];
const REACH = 0.43;
const TILT = 0.2;
let spin = 0;
let energy = 0;
let lastFrame = 0;

function drawArt(size) {
    const line = size * 0.062;
    const outlined = (shape) => {
        art.globalCompositeOperation = 'destination-out';
        shape(true);
        art.globalCompositeOperation = 'source-over';
        shape(false);
    };
    const half = (orbit, from, to) => outlined(gap => {
        art.strokeStyle = orbit.color;
        art.lineWidth = gap ? line * 1.5 : line;
        art.beginPath();
        art.ellipse(0, 0, size * REACH, size * TILT, orbit.angle + spin, from, to);
        art.stroke();
    });

    art.setTransform(scale, 0, 0, scale, size / 2 * scale, size / 2 * scale);
    art.globalCompositeOperation = 'source-over';
    art.clearRect(-size / 2, -size / 2, size, size);
    ORBITS.forEach(orbit => half(orbit, Math.PI, 2 * Math.PI));
    outlined(gap => {
        art.fillStyle = YELLOW;
        art.strokeStyle = INK;
        art.lineWidth = size * 0.027;
        art.beginPath();
        art.arc(0, 0, size * (gap ? 0.145 : 0.12), 0, 2 * Math.PI);
        art.fill();
        if (gap) return;
        art.stroke();
        [-1, 1].forEach(side => {
            art.beginPath();
            art.arc(side * size * 0.15, 0, size * 0.105, side < 0 ? -0.95 : Math.PI - 0.95, side < 0 ? 0.95 : Math.PI + 0.95);
            art.stroke();
        });
    });
    ORBITS.forEach(orbit => half(orbit, -0.02, Math.PI + 0.02));
}

// Solid little balls that run along the painted orbits
function drawBalls() {
    const radius = logo.size * 0.034;
    ORBITS.forEach(orbit => {
        const turn = orbit.angle + spin;
        const along = Math.cos(orbit.ball) * logo.size * REACH;
        const across = Math.sin(orbit.ball) * logo.size * TILT;
        ctx.save();
        ctx.translate(
            logo.x + along * Math.cos(turn) - across * Math.sin(turn),
            logo.y + along * Math.sin(turn) + across * Math.cos(turn)
        );
        ctx.rotate(orbit.ball * 3);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, 2 * Math.PI);
        ctx.fillStyle = YELLOW;
        ctx.strokeStyle = INK;
        ctx.lineWidth = radius * 0.28;
        ctx.fill();
        ctx.stroke();
        ctx.lineWidth = radius * 0.2;
        [-1, 1].forEach(side => {
            ctx.beginPath();
            ctx.arc(side * radius * 1.25, 0, radius * 0.85, side < 0 ? -0.9 : Math.PI - 0.9, side < 0 ? 0.9 : Math.PI + 0.9);
            ctx.stroke();
        });
        ctx.restore();
    });
}

function draw(now) {
    frame = 0;
    mains.concat(crosses).forEach(string => {
        const before = string.shift;
        update(string, now);
        if (string.shift !== before) stringsDirty = true;
    });
    if (stringsDirty) drawStrings();
    stringsDirty = false;

    // Plucking the strings excites the atom; it settles again by itself
    const step = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    energy *= Math.exp(-step * 0.9);
    if (!reducedMotion.matches) {
        spin += step * (0.06 + energy * 0.25);
        ORBITS.forEach(orbit => { orbit.ball += step * (0.9 + energy * 3) * Math.sqrt(tension / 52); });
    }

    const { x, y, size } = logo;
    drawArt(size);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(bed.canvas, 0, 0, width, height);
    // Take the bare strings out from under the logo, then put painted ones back
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(art.canvas, x - size / 2, y - size / 2, size, size);
    ctx.globalCompositeOperation = 'source-over';
    art.setTransform(1, 0, 0, 1, 0, 0);
    art.globalCompositeOperation = 'destination-in';
    art.drawImage(paint.canvas, 0, 0);
    ctx.drawImage(art.canvas, x - size / 2, y - size / 2, size, size);
    drawBalls();

    if (heroVisible && !reducedMotion.matches) requestDraw();
}

// No drawing while the hero is off screen
new IntersectionObserver(([entry]) => {
    heroVisible = entry.isIntersecting;
    if (heroVisible) requestDraw();
}).observe(hero);

function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
}

function release(string, amount, index, delay = 0) {
    string.held = 0;
    string.amp = amount;
    string.start = performance.now() + delay;
    if (!delay) {
        ping(index);
        energy = Math.min(2.5, energy + 0.12);
    }
    requestDraw();
}

// Pull any string the pointer crosses, then let go once it is stretched too far
let last = null;

function pull(strings, from, to, along, length) {
    const reach = 26 * Math.sqrt(52 / tension);
    strings.forEach((string, i) => {
        const offset = to - string.rest;
        const crossed = (from - string.rest) * offset < 0;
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

if (!reducedMotion.matches) {
    hero.addEventListener('pointermove', (event) => {
        const box = canvas.getBoundingClientRect();
        const point = { x: event.clientX - box.left, y: event.clientY - box.top };
        if (last) {
            pull(mains, last.x, point.x, point.y, height);
            pull(crosses, last.y, point.y, point.x, width);
            requestDraw();
        }
        last = point;
    });
    ['pointerleave', 'pointerup', 'pointercancel'].forEach(type => hero.addEventListener(type, letGo));
}

// One strum across the bed on arrival
function strum() {
    if (reducedMotion.matches) return;
    mains.forEach((string, i) => {
        string.at = 0.5;
        release(string, 14, i, 250 + i * 22);
    });
}

new ResizeObserver(resize).observe(hero);
resize();
strum();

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
    if (!reducedMotion.matches) {
        const middle = Math.floor(mains.length * 0.75);
        for (let i = middle - 3; i <= middle + 3; i++) {
            if (mains[i]) release(mains[i], 12, i, i === middle ? 0 : 1);
        }
    } else {
        ping(tension);
    }
});
