'use strict';

/* ============================================================
   Сайт-подарок: тоннель из фотографий (статическая версия).
   Фото берутся из photos.js, фразы — из phrases.js.
   ============================================================ */

/* ---------- Настройки тоннеля ---------- */
const TUNNEL_LENGTH = 250;   // длина тоннеля в фотографиях
const SPACING       = 340;   // расстояние между фото по глубине (px)
const SCROLL_PER_PH = 95;    // сколько px прокрутки приходится на одно фото
const GOLDEN        = 2.399963229728653; // золотой угол — для красивого спирального разброса
const Y_SCALE       = 0.72;  // лёгкое сжатие тоннеля по вертикали под широкий экран
const CAM_EASE      = 0.10;  // плавность «полёта» камеры (меньше = плавнее/медленнее)
const NEAR_FADE_IN  = -120;  // screenZ, при котором фото уже почти у камеры
const NEAR_FADE_OUT = 320;   // screenZ, при котором фото улетело за камеру
const FAR_FADE_FAR  = -8000; // screenZ, дальше которого фото ещё не видно
const FAR_FADE_NEAR = -6200; // screenZ, к которому фото полностью проявилось

/* ---------- Состояние ---------- */
let photos    = [];   // объекты { el, z }
let phrases   = [];
let camZ      = 0;     // текущая глубина камеры
let tunnelDepth   = 0;
let scrollHeight  = 0;
let unlocked  = false;
let currentSlot = -1;
let endShown  = false;
let ended     = false;   // тоннель пройден — анимация остановлена

/* ---------- Элементы ---------- */
const $modal      = document.getElementById('confirm-modal');
const $confirmBtn = document.getElementById('confirm-btn');
const $loader     = document.getElementById('loader');
const $scene      = document.getElementById('scene');
const $tunnel     = document.getElementById('tunnel');
const $phrase     = document.getElementById('phrase');
const $scrollHint = document.getElementById('scroll-hint');
const $endScreen  = document.getElementById('end-screen');
const $continueBtn= document.getElementById('continue-btn');
const $track      = document.getElementById('scroll-track');

document.body.classList.add('locked');

/* ============================================================
   Шаг 1. Окно-подтверждение
   ============================================================ */
$confirmBtn.addEventListener('click', () => {
    $modal.classList.add('hidden');
    $loader.classList.remove('hidden');
    startLoading();
});

/* ============================================================
   Шаг 2. Загрузка: сердце растёт ~7.5с (см. CSS), параллельно
   строим тоннель и подгружаем первые фото.
   ============================================================ */
async function startLoading() {
    const minDelay = wait(7500); // столько же длится анимация роста сердца

    try {
        phrases = (window.PHRASES && window.PHRASES.length)
            ? window.PHRASES : ['Ты — лучшая'];
        const tunnelList = buildTunnelList(window.PHOTOS || []);
        buildTunnel(tunnelList);
        await preloadFirstPhotos(tunnelList);
    } catch (e) {
        console.error('Не удалось подготовить тоннель:', e);
        phrases = phrases.length ? phrases : ['Ты — лучшая'];
    }

    await minDelay;
    unlockSite();
}

/* Собираем список фото для тоннеля: TUNNEL_LENGTH штук,
   каждое фото встречается минимум 2 раза, случайный порядок. */
function buildTunnelList(unique) {
    if (!unique.length) return [];

    let pool = [];
    if (unique.length * 2 <= TUNNEL_LENGTH) {
        // гарантируем каждому фото минимум два появления...
        pool = unique.concat(unique);
        // ...а остаток добиваем случайными фото
        while (pool.length < TUNNEL_LENGTH) {
            pool.push(unique[(Math.random() * unique.length) | 0]);
        }
    } else {
        // фото больше, чем половина длины тоннеля — просто повторяем
        while (pool.length < TUNNEL_LENGTH) {
            pool = pool.concat(unique);
        }
    }

    shuffle(pool);
    pool = pool.slice(0, TUNNEL_LENGTH);

    // стараемся не показывать одно и то же фото два раза подряд
    for (let i = 1; i < pool.length; i++) {
        if (pool[i] === pool[i - 1]) {
            for (let j = i + 1; j < pool.length; j++) {
                if (pool[j] !== pool[i - 1]
                        && (j + 1 >= pool.length || pool[j + 1] !== pool[i])) {
                    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
                    break;
                }
            }
        }
    }
    return pool;
}

/* Строим тоннель из фотографий */
function buildTunnel(list) {
    tunnelDepth  = list.length * SPACING;
    scrollHeight = list.length * SCROLL_PER_PH;

    const frag = document.createDocumentFragment();
    list.forEach((name, i) => {
        const rnd1 = pseudoRandom(i + 1);
        const rnd2 = pseudoRandom(i + 99);

        const angle  = i * GOLDEN;
        const radius = 430 + rnd1 * 250;            // разный радиус — тоннель «живой»
        const x =  Math.cos(angle) * radius;
        const y =  Math.sin(angle) * radius * Y_SCALE;
        const z = -i * SPACING;
        const tilt = (rnd2 - 0.5) * 14;             // лёгкий наклон фото ±7°

        const el = document.createElement('div');
        el.className = 'photo';
        el.style.transform =
            `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z}px) rotateZ(${tilt.toFixed(1)}deg)`;
        el.style.display = 'none';

        const img = document.createElement('img');
        img.src = 'photos/' + encodeURIComponent(name);
        img.alt = '';
        img.draggable = false;
        el.appendChild(img);

        frag.appendChild(el);
        photos.push({ el: el, z: z, visible: false });
    });
    $tunnel.appendChild(frag);
}

/* Подгружаем первые фото, чтобы старт был плавным */
function preloadFirstPhotos(list) {
    const first = list.slice(0, 24);
    return Promise.race([
        Promise.allSettled(first.map(name => new Promise(res => {
            const im = new Image();
            im.onload = im.onerror = res;
            im.src = 'photos/' + encodeURIComponent(name);
        }))),
        wait(7000), // не ждём вечно
    ]);
}

/* ============================================================
   Разблокировка сайта — появляется возможность листать
   ============================================================ */
function unlockSite() {
    $track.style.height = (scrollHeight + window.innerHeight) + 'px';

    $loader.style.opacity = '0';
    setTimeout(() => $loader.classList.add('hidden'), 900);

    $scene.classList.remove('hidden');
    $phrase.classList.remove('hidden');
    $scrollHint.classList.remove('hidden');
    document.body.classList.remove('locked');

    setPhrase(0);
    unlocked = true;
    requestAnimationFrame(loop);
}

/* ============================================================
   Шаг 3-5. Главный цикл: плавный полёт по тоннелю
   ============================================================ */
function loop() {
    if (ended) return;   // после финала цикл останавливается

    const maxScroll = scrollHeight;
    const progress  = maxScroll > 0 ? clamp(window.scrollY / maxScroll, 0, 1) : 0;
    const targetZ   = progress * tunnelDepth;

    // плавное «догоняние» камеры — отсюда ощущение мягкого полёта
    camZ += (targetZ - camZ) * CAM_EASE;
    if (Math.abs(targetZ - camZ) < 0.4) camZ = targetZ;

    $tunnel.style.transform = `translateZ(${camZ.toFixed(1)}px)`;

    renderPhotos();
    updatePhrase();
    checkEnd(progress);

    requestAnimationFrame(loop);
}

/* Показ/скрытие и прозрачность фото в зависимости от глубины */
function renderPhotos() {
    for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        const screenZ = p.z + camZ;

        let opacity = 0;
        if (screenZ > FAR_FADE_FAR && screenZ < NEAR_FADE_OUT) {
            const farIn  = smoothstep(FAR_FADE_FAR, FAR_FADE_NEAR, screenZ);
            const nearOut = 1 - smoothstep(NEAR_FADE_IN, NEAR_FADE_OUT, screenZ);
            opacity = farIn * nearOut;
        }

        if (opacity > 0.01) {
            if (!p.visible) { p.el.style.display = 'block'; p.visible = true; }
            p.el.style.opacity = opacity.toFixed(3);
        } else if (p.visible) {
            p.el.style.display = 'none';
            p.visible = false;
        }
    }
}

/* ============================================================
   Шаг 5. Смена милых фраз в центре экрана
   ============================================================ */
function updatePhrase() {
    const slot = Math.floor(camZ / (SPACING * 1.7));
    if (slot !== currentSlot && slot >= 0) {
        currentSlot = slot;
        setPhrase(slot % phrases.length);
    }
}

function setPhrase(index) {
    $phrase.classList.add('swap');           // плавно прячем
    setTimeout(() => {
        $phrase.textContent = phrases[index] || '';
        $phrase.classList.remove('swap');    // плавно показываем
    }, 230);
}

/* ============================================================
   Шаг 6. Финальный экран «я тебя люблю»
   ============================================================ */
function checkEnd(progress) {
    if (!endShown && progress >= 0.985) {
        endShown = true;
        ended = true;                        // останавливаем полёт по тоннелю
        $endScreen.classList.remove('hidden');
        $phrase.classList.add('hidden');     // фраза больше не нужна
        $scrollHint.classList.add('hidden');
        document.body.classList.add('locked'); // запрещаем скролл тоннеля
        requestAnimationFrame(() => $endScreen.classList.add('visible'));
        setTimeout(launchConfetti, 550);     // взрыв конфетти-сердечек
    }
}

/* ============================================================
   Взрыв конфетти в форме сердечек из центра экрана
   ============================================================ */
const $confetti = document.getElementById('confetti');
const cctx = $confetti.getContext('2d');
let confettiParticles = [];
let confettiRunning = false;

const HEART_COLORS = ['#ff5d8f', '#ff7eb3', '#ff9ec2', '#ff3d6e', '#ffd1e3', '#e21d63'];

function resizeConfetti() {
    $confetti.width = window.innerWidth;
    $confetti.height = window.innerHeight;
}
resizeConfetti();
window.addEventListener('resize', resizeConfetti);

/* Одна «вспышка» сердечек из центра */
function spawnBurst(count) {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 4 + Math.random() * 10;
        confettiParticles.push({
            x: cx, y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 3,   // чуть вверх — красивее
            size: 11 + Math.random() * 22,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.32,
            color: HEART_COLORS[(Math.random() * HEART_COLORS.length) | 0],
            life: 1,
            decay: 0.005 + Math.random() * 0.006,
        });
    }
}

function launchConfetti() {
    resizeConfetti();
    spawnBurst(110);                          // основной взрыв
    setTimeout(() => spawnBurst(55), 220);    // и две волны поменьше
    setTimeout(() => spawnBurst(40), 480);
    if (!confettiRunning) {
        confettiRunning = true;
        requestAnimationFrame(confettiLoop);
    }
}

function confettiLoop() {
    cctx.clearRect(0, 0, $confetti.width, $confetti.height);
    for (let i = confettiParticles.length - 1; i >= 0; i--) {
        const p = confettiParticles[i];
        p.vy += 0.17;          // гравитация
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        p.life -= p.decay;
        if (p.life <= 0 || p.y > $confetti.height + 80) {
            confettiParticles.splice(i, 1);
            continue;
        }
        drawHeart(cctx, p.x, p.y, p.size, p.rot, p.color, Math.max(0, p.life));
    }
    if (confettiParticles.length > 0) {
        requestAnimationFrame(confettiLoop);
    } else {
        confettiRunning = false;
        cctx.clearRect(0, 0, $confetti.width, $confetti.height);
    }
}

/* Рисуем одно сердечко на канвасе */
function drawHeart(ctx, x, y, size, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(size, size);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -0.25);
    ctx.bezierCurveTo(-0.25, -0.7, -0.95, -0.45, -0.5, 0.1);
    ctx.bezierCurveTo(-0.32, 0.32, -0.12, 0.5, 0, 0.7);
    ctx.bezierCurveTo(0.12, 0.5, 0.32, 0.32, 0.5, 0.1);
    ctx.bezierCurveTo(0.95, -0.45, 0.25, -0.7, 0, -0.25);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

/* Кнопка «получить подарочек» — гифка превращается в QR-код. */
$continueBtn.addEventListener('click', continueQuest);

function continueQuest() {
    $continueBtn.classList.add('hidden');
    const media = document.getElementById('end-media');
    media.src = 'invite_qr/qr.png';
    media.classList.add('is-qr');
}

/* ============================================================
   Прочее
   ============================================================ */
// Прячем подсказку про скролл после первого движения
window.addEventListener('scroll', () => {
    if (unlocked && window.scrollY > 60) {
        $scrollHint.style.opacity = '0';
    }
}, { passive: true });

window.addEventListener('resize', () => {
    if (unlocked) $track.style.height = (scrollHeight + window.innerHeight) + 'px';
});

/* ---------- Утилиты ---------- */
function wait(ms) { return new Promise(res => setTimeout(res, ms)); }

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
}

/* Перемешивание массива (алгоритм Фишера-Йетса) */
function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
}

/* Детерминированный «случайный» 0..1 по индексу */
function pseudoRandom(n) {
    const s = Math.sin(n * 12.9898) * 43758.5453;
    return s - Math.floor(s);
}
