// El cambio de año ocurre al mismo tiempo para los dos, a medianoche en Galápagos.
(() => {
    const end = Date.parse('2027-01-01T00:00:00-06:00');
    if (Date.now() >= end) return;

    const theme = document.createElement('link');
    theme.rel = 'stylesheet';
    theme.href = 'navidad.css';
    document.head.append(theme);
    let timer;

    // Cuatro frases cortas de campanitas. Se sintetizan al pulsar, sin descargar audio.
    const bells = [
        // Cascabeles, campanas de la plaza, cajita de música y estrellas.
        { notes: [659, 659, 659, 784], step: .082, tail: .24, overtone: 2.72 },
        { notes: [784, 523], step: .15, tail: .49, overtone: 2.01 },
        { notes: [784, 880, 784, 659], step: .087, tail: .30, overtone: 3.01 },
        { notes: [523, 659, 784, 1047], step: .061, tail: .39, overtone: 2.42 }
    ];
    let soundIndex = 0;
    let output;

    function silence() {
        if (!output) return;
        output.gain.setTargetAtTime(0, output.context.currentTime, .009);
        output = null;
    }

    function playButton(context) {
        if (!context) return;
        silence();
        const sound = bells[soundIndex];
        soundIndex = (soundIndex + 1) % bells.length;
        const mix = context.createGain();
        output = mix;
        mix.connect(context.destination);
        const now = context.currentTime;
        sound.notes.forEach((pitch, i) => {
            const start = now + i * sound.step;
            // El segundo parcial le da a cada campana un timbre distinto.
            [1, sound.overtone].forEach((factor, partial) => {
                const tone = context.createOscillator();
                const volume = context.createGain();
                const finish = start + sound.tail * (partial ? .45 : 1);
                tone.frequency.value = pitch * factor;
                volume.gain.setValueAtTime(0, start);
                volume.gain.linearRampToValueAtTime(partial ? .009 : .032, start + .006);
                volume.gain.exponentialRampToValueAtTime(.0001, finish);
                tone.connect(volume);
                volume.connect(mix);
                if (!partial && i === sound.notes.length - 1) {
                    tone.onended = () => {
                        mix.disconnect();
                        if (output === mix) output = null;
                    };
                }
                tone.start(start);
                tone.stop(finish + .01);
            });
        });
    }

    window.navidad2026 = { active: () => Date.now() < end, playButton, silence };

    function checkSeason() {
        clearTimeout(timer);
        const left = end - Date.now();
        if (left > 0) {
            timer = setTimeout(checkSeason, Math.min(left, 86400000));
            return;
        }
        document.querySelectorAll('[data-navidad]').forEach(element => element.remove());
        theme.remove();
        silence();
        delete window.navidad2026;
        document.dispatchEvent(new Event('fin-navidad'));
        window.removeEventListener('pageshow', checkSeason);
        document.removeEventListener('visibilitychange', checkSeason);
    }

    function decorate() {
        if (Date.now() >= end) {
            checkSeason();
            return;
        }
        // Todos los adornos son locales y comparten los mismos dibujos.
        const art = (name, className) =>
            `<svg class="${className}" width="0" height="0" aria-hidden="true" focusable="false" data-navidad><use href="navidad.svg#${name}"/></svg>`;
        document.body.insertAdjacentHTML('afterbegin', `
            <div class="winter-night" hidden aria-hidden="true" data-navidad>
                <div class="winter-forest">${art('forest', 'hills')}${art('forest', 'hills')}</div>
                ${art('tree', 'winter-tree')}
                ${art('cottage', 'winter-cottage')}
                <div class="winter-snow"></div>
            </div>`);
        document.querySelector('header .subtitle').insertAdjacentHTML('beforebegin',
            '<p class="winter-greeting" hidden data-navidad>Mi lugar favorito en Navidad es contigo.</p>');
        document.querySelectorAll('.tab-content > .card').forEach(card => {
            card.insertAdjacentHTML('afterbegin', art('holly', 'winter-holly'));
        });
        document.querySelector('#tab1 .card').insertAdjacentHTML('beforeend',
            art('tree', 'winter-photo-tree') + art('cottage', 'winter-photo-cottage'));
        document.querySelector('#garden-bed').insertAdjacentHTML('afterbegin', art('tree', 'garden-fir'));
        document.querySelector('.house-facade-art').insertAdjacentHTML('beforeend', `
            <g aria-hidden="true" data-navidad>
                <use href="navidad.svg#tree" x="55" y="135" width="204" height="255"/>
                <use href="navidad.svg#tree" x="662" y="187" width="160" height="200"/>
                <path d="M250 178L450 48 650 178" stroke="#fdfdfa" stroke-width="17" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M263 191L450 70 637 191" fill="none" stroke="#ffda70" stroke-linecap="round" stroke-width="8" stroke-dasharray="1 20"/>
                <circle cx="450" cy="156" r="27" fill="none" stroke="#265946" stroke-width="12"/>
                <circle cx="450" cy="156" r="27" fill="none" stroke="#c64144" stroke-linecap="round" stroke-width="7" stroke-dasharray="1 16"/>
                <use href="navidad.svg#holly" x="402" y="149" width="96" height="58"/>
            </g>`);
        window.addEventListener('pageshow', checkSeason);
        document.addEventListener('visibilitychange', checkSeason);
        checkSeason();
    }

    document.addEventListener('DOMContentLoaded', decorate, { once: true });
})();
