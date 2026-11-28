"use strict";

// --- NAVEGACIÓN ENTRE PESTAÑAS ---
function openTab(event, tabId) {
    document.querySelectorAll('.tab-content').forEach(panel => {
        panel.style.display = 'none';
        panel.classList.remove('active');
    });

    document.querySelectorAll('.tab-btn').forEach(button => {
        const selected = button.getAttribute('aria-controls') === tabId;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
    });

    const panel = document.getElementById(tabId);
    if (panel) {
        panel.style.display = 'block';
        panel.classList.add('active');
    }
}

window.openTab = openTab;

document.querySelectorAll('.tab-btn').forEach(button => {
    button.addEventListener('click', () => {
        openTab({ currentTarget: button }, button.getAttribute('aria-controls'));
    });
});

const initialTab = document.querySelector('.tab-btn.active') || document.querySelector('.tab-btn');
if (initialTab) openTab({ currentTarget: initialTab }, initialTab.getAttribute('aria-controls'));

function getStoredValue(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function setStoredValue(key, value) {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

// --- CRONÓMETRO DE TIEMPO JUNTOS ---
const startDate = new Date(2026, 7, 15, 23, 0, 0);

function updateTimer() {
    const elapsed = Math.max(0, Date.now() - startDate.getTime());
    const values = {
        days: Math.floor(elapsed / 86400000),
        hours: Math.floor((elapsed / 3600000) % 24),
        minutes: Math.floor((elapsed / 60000) % 60),
        seconds: Math.floor((elapsed / 1000) % 60)
    };
    const formatNumber = value => String(value).padStart(2, '0');
    ['days', 'hours', 'minutes', 'seconds'].forEach(id => {
        const element = document.getElementById(id);
        if (element) element.textContent = id === 'days' ? values[id] : formatNumber(values[id]);
    });
}

// --- CUENTA REGRESIVA PARA EL REENCUENTRO ---
const reunionDateInput = document.getElementById('reunion-date');
const reunionDateStorageKey = 'anitaFernandoReunionDate';
const reunionClock = new Date();

function formatLocalDate(year, month, day) {
    return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

function decemberRange() {
    const now = new Date();
    const year = now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);
    return {
        min: formatLocalDate(year, 12, 1),
        max: formatLocalDate(year, 12, 31)
    };
}

function getDefaultReunionDate() {
    return decemberRange().min;
}

function updateReunionTimer() {
    if (!reunionDateInput) return;
    const [year, month, day] = reunionDateInput.value.split('-').map(Number);
    if (!year || month !== 12 || !day) return;

    // Mantiene fija la hora local de apertura para que el contador avance cada segundo.
    const target = new Date(year, month - 1, day, reunionClock.getHours(), reunionClock.getMinutes(), reunionClock.getSeconds());
    const now = new Date();
    let difference = Math.max(0, target.getTime() - now.getTime());
    const days = Math.floor(difference / 86400000);
    difference %= 86400000;
    const hours = Math.floor(difference / 3600000);
    difference %= 3600000;
    const minutes = Math.floor(difference / 60000);
    const seconds = Math.floor((difference % 60000) / 1000);
    const values = {
        'reunion-days': days,
        'reunion-hours': hours,
        'reunion-minutes': minutes,
        'reunion-seconds': seconds
    };

    Object.entries(values).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = id === 'reunion-days' ? value : String(value).padStart(2, '0');
    });

    const message = document.getElementById('reunion-message');
    if (message) {
        message.textContent = target.getTime() <= now.getTime()
            ? '¡Llegó el día de volver a vernos! 🤍'
            : 'Ya falta un poquito menos 🤍';
    }
}

if (reunionDateInput) {
    const { min, max } = decemberRange();
    reunionDateInput.min = min;
    reunionDateInput.max = max;
    const savedDate = getStoredValue(reunionDateStorageKey);
    reunionDateInput.value = savedDate && savedDate >= min && savedDate <= max
        ? savedDate
        : getDefaultReunionDate();

    reunionDateInput.addEventListener('change', () => {
        if (reunionDateInput.value < min || reunionDateInput.value > max) {
            reunionDateInput.value = getDefaultReunionDate();
        }
        setStoredValue(reunionDateStorageKey, reunionDateInput.value);
        updateReunionTimer();
    });
    setStoredValue(reunionDateStorageKey, reunionDateInput.value);
    updateReunionTimer();
}

// --- CONEXIÓN CON SUPABASE ---
const appConfig = window.APP_CONFIG || {};
const supabaseUrl = String(appConfig.supabaseUrl || '').trim().replace(/\/+$/, '');
const supabasePublishableKey = String(appConfig.supabasePublishableKey || '').trim();
const supabaseReady = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)
    && supabasePublishableKey.startsWith('sb_publishable_');
const memoriesEndpoint = supabaseUrl + '/rest/v1/memories';
const storageBucket = 'shared-memories';
let sharedMemories = [];

function supabaseErrorMessage(status, details) {
    if (details && /bucket not found|nosuchbucket/i.test(details)) {
        return 'Falta crear el espacio para las fotos. En Supabase, ejecuta completo el archivo supabase/setup.sql.';
    }
    if (status === 401 || status === 403) {
        return 'Supabase rechazó el acceso. Revisa la URL, la clave publicable y las políticas RLS.';
    }
    if (status === 404 || status === 406) {
        return 'No se encontró la tabla o el almacenamiento. Ejecuta el archivo supabase/setup.sql.';
    }
    if (details && /row-level security|permission denied/i.test(details)) {
        return 'Supabase bloqueó la operación. Revisa las políticas de acceso del archivo setup.sql.';
    }
    return 'No se pudo conectar con el espacio compartido. Inténtalo de nuevo en un momento.';
}

async function supabaseRequest(path, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('apikey', supabasePublishableKey);
    headers.set('Authorization', 'Bearer ' + supabasePublishableKey);

    const response = await fetch(supabaseUrl + path, { ...options, headers });
    const responseText = await response.text();
    if (!response.ok) {
        let detail = responseText;
        try {
            const parsed = JSON.parse(responseText);
            detail = parsed.message || parsed.error_description || parsed.error || responseText;
        } catch {
            // Se conserva el texto de error que devolvió el servidor.
        }
        const error = new Error(supabaseErrorMessage(response.status, detail));
        error.status = response.status;
        error.details = detail;
        throw error;
    }

    if (!responseText) return null;
    try {
        return JSON.parse(responseText);
    } catch {
        return responseText;
    }
}

function safeHttpUrl(value) {
    if (!value) return '';
    try {
        const parsed = new URL(value);
        return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
    } catch {
        return '';
    }
}

function songPlayerInfo(value) {
    const safeUrl = safeHttpUrl(value);
    if (!safeUrl) return null;

    let url;
    try {
        url = new URL(safeUrl);
    } catch {
        return null;
    }

    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const youtubeHosts = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'youtube-nocookie.com']);
    if (youtubeHosts.has(host)) {
        const pathParts = url.pathname.split('/').filter(Boolean);
        let videoId = '';
        if (host === 'youtu.be') {
            videoId = pathParts[0] || '';
        } else {
            videoId = url.searchParams.get('v') || '';
            if (!videoId) {
                const videoPathIndex = pathParts.findIndex(part => ['embed', 'shorts', 'live', 'v'].includes(part));
                if (videoPathIndex !== -1) videoId = pathParts[videoPathIndex + 1] || '';
            }
        }

        if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
            const embedUrl = new URL('https://www.youtube-nocookie.com/embed/' + videoId);
            embedUrl.searchParams.set('controls', '1');
            embedUrl.searchParams.set('playsinline', '1');
            embedUrl.searchParams.set('rel', '0');
            embedUrl.searchParams.set('hl', 'es');
            return { type: 'youtube', src: embedUrl.href, linkLabel: 'Abrir en YouTube ♫' };
        }
    }

    if (host === 'open.spotify.com') {
        const pathParts = url.pathname.split('/').filter(Boolean).filter(part => !/^intl-[a-z]{2}$/i.test(part));
        const type = pathParts[0] || '';
        const itemId = pathParts[1] || '';
        if (['track', 'album', 'playlist', 'artist', 'show', 'episode'].includes(type)
            && /^[A-Za-z0-9]+$/.test(itemId)) {
            const embedUrl = new URL('/embed/' + type + '/' + itemId, 'https://open.spotify.com');
            embedUrl.searchParams.set('utm_source', 'generator');
            return {
                type: 'spotify',
                src: embedUrl.href,
                height: type === 'track' || type === 'episode' ? 152 : 352,
                linkLabel: 'Abrir en Spotify ♫'
            };
        }
    }

    if (/\.(?:aac|flac|m4a|mp3|oga|ogg|opus|wav)$/i.test(url.pathname)) {
        return { type: 'audio', src: safeUrl, linkLabel: 'Abrir audio ♫' };
    }

    return { type: 'link', src: safeUrl, linkLabel: 'Abrir canción ♫' };
}

function publicPhotoUrl(path) {
    // Solo se muestran fotos subidas con el formato que usa esta página.
    if (!/^(?:songs|dedications)\/[0-9a-f-]{36}\.jpg$/i.test(String(path || ''))) return '';
    return supabaseUrl + '/storage/v1/object/public/' + storageBucket + '/' + path
        .split('/').map(encodeURIComponent).join('/');
}

function formatEntryDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

function setStatus(element, message) {
    if (element) element.textContent = message;
}

function makeDateElement(value) {
    const date = document.createElement('time');
    date.className = 'entry-date';
    date.dateTime = value || '';
    date.textContent = formatEntryDate(value);
    return date;
}

// Las fotos se comprimen antes de enviarse. El bucket limita cada archivo a 1 MB.
function compressPhoto(file) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            reject(new Error('Elige un archivo de imagen válido.'));
            return;
        }
        if (file.size > 15 * 1024 * 1024) {
            reject(new Error('La foto original debe pesar menos de 15 MB.'));
            return;
        }

        const objectUrl = URL.createObjectURL(file);
        const photo = new Image();
        photo.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('No se pudo abrir la foto. Prueba con otra imagen.'));
        };
        photo.onload = async () => {
            URL.revokeObjectURL(objectUrl);
            const contextCanvas = document.createElement('canvas');
            let maxSide = 1200;
            let quality = 0.82;

            try {
                for (let attempt = 0; attempt < 9; attempt += 1) {
                    const scale = Math.min(1, maxSide / Math.max(photo.width, photo.height));
                    contextCanvas.width = Math.max(1, Math.round(photo.width * scale));
                    contextCanvas.height = Math.max(1, Math.round(photo.height * scale));
                    const context = contextCanvas.getContext('2d');
                    if (!context) throw new Error('No se pudo preparar la foto.');
                    context.fillStyle = '#ffffff';
                    context.fillRect(0, 0, contextCanvas.width, contextCanvas.height);
                    context.drawImage(photo, 0, 0, contextCanvas.width, contextCanvas.height);

                    const blob = await new Promise((done, fail) => {
                        contextCanvas.toBlob(result => {
                            if (result) done(result);
                            else fail(new Error('No se pudo comprimir la foto.'));
                        }, 'image/jpeg', quality);
                    });
                    if (blob.size <= 900 * 1024) {
                        resolve(blob);
                        return;
                    }
                    if (quality > 0.58) quality -= 0.08;
                    else {
                        maxSide *= 0.8;
                        quality = 0.76;
                    }
                }
                reject(new Error('La foto no se pudo reducir lo suficiente. Elige una imagen más pequeña.'));
            } catch (error) {
                reject(error);
            }
        };
        photo.src = objectUrl;
    });
}

async function uploadSharedPhoto(file, folder) {
    const blob = await compressPhoto(file);
    const safeFolder = folder === 'dedications' ? 'dedications' : 'songs';
    const path = safeFolder + '/' + crypto.randomUUID() + '.jpg';
    await supabaseRequest('/storage/v1/object/' + storageBucket + '/' + path
        .split('/').map(encodeURIComponent).join('/'), {
        method: 'POST',
        headers: {
            'Content-Type': 'image/jpeg',
            'x-upsert': 'false'
        },
        body: blob
    });
    return path;
}

async function deleteSharedPhoto(path) {
    if (!/^(?:songs|dedications)\/[0-9a-f-]{36}\.jpg$/i.test(String(path || ''))) return;
    await supabaseRequest('/storage/v1/object/' + storageBucket, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] })
    });
}

async function loadSharedMemories() {
    let rows;
    try {
        rows = await supabaseRequest(
            '/rest/v1/memories?select=id,kind,title,content,song_url,image_path,created_at,reactions&order=created_at.desc&limit=200'
        );
    } catch (error) {
        if (!(error.status === 400 || error.status === 404) || !/reactions|schema cache/i.test(error.details || '')) throw error;
        rows = await supabaseRequest(
            '/rest/v1/memories?select=id,kind,title,content,song_url,image_path,created_at&order=created_at.desc&limit=200'
        );
    }
    sharedMemories = Array.isArray(rows) ? rows.map(memory => Object.assign({ reactions: {} }, memory)) : [];
    renderMusic();
    renderDiary();
    renderDedications();
    if (virtualHouse) {
        if (!housePanelHasFocus()) renderVirtualHouse();
        checkHouseMilestones();
    }
}

let editingMemoryId = null;

function statusForMemory(memory) {
    if (memory.kind === 'music') return musicStatus;
    if (memory.kind === 'dedication') return dedicationStatus;
    return diaryStatus;
}

function createMemoryButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
}

function renderMemoryActions(memory, card) {
    if (editingMemoryId === memory.id) {
        renderMemoryEditor(memory, card);
        return;
    }

    const actions = document.createElement('div');
    actions.className = 'memory-actions';
    actions.append(
        createMemoryButton('Editar ✎', 'memory-action-btn', () => {
            editingMemoryId = memory.id;
            renderMusic();
            renderDiary();
            renderDedications();
        }),
        createMemoryButton('Borrar ×', 'memory-action-btn danger', async () => {
            if (!window.confirm('¿Quieres borrar este recuerdo de la página para todos?')) return;
            const status = statusForMemory(memory);
            setStatus(status, 'Borrando recuerdo...');
            try {
                await supabaseRequest('/rest/v1/memories?id=eq.' + encodeURIComponent(memory.id), {
                    method: 'DELETE',
                    headers: { 'Prefer': 'return=minimal' }
                });
                sharedMemories = sharedMemories.filter(item => item.id !== memory.id);
                renderMusic();
                renderDiary();
                renderDedications();
                if (memory.image_path) {
                    try { await deleteSharedPhoto(memory.image_path); } catch { /* La publicación ya fue borrada. */ }
                }
                setStatus(status, 'El recuerdo se borró de la página para todos.');
            } catch (error) {
                setStatus(status, error.message || 'No se pudo borrar el recuerdo.');
            }
        })
    );
    card.append(actions);
}

function renderMemoryEditor(memory, card) {
    const form = document.createElement('form');
    form.className = 'memory-edit-form';

    const titleLabel = document.createElement('label');
    titleLabel.className = 'field-label';
    titleLabel.textContent = memory.kind === 'music' ? 'Nombre de la canción' : 'Título';
    const title = document.createElement('input');
    title.type = 'text';
    title.maxLength = 100;
    title.value = memory.title || '';
    title.required = memory.kind !== 'diary';
    titleLabel.append(title);

    const contentLabel = document.createElement('label');
    contentLabel.className = 'field-label';
    contentLabel.textContent = memory.kind === 'music' ? 'Lo que queremos recordar' : 'Texto';
    const content = document.createElement('textarea');
    content.rows = 5;
    content.maxLength = memory.kind === 'music' ? 2000 : 3000;
    content.value = memory.content || '';
    content.required = true;
    contentLabel.append(content);
    form.append(titleLabel, contentLabel);

    let songUrl;
    if (memory.kind === 'music') {
        const urlLabel = document.createElement('label');
        urlLabel.className = 'field-label';
        urlLabel.textContent = 'Enlace de la canción (opcional)';
        songUrl = document.createElement('input');
        songUrl.type = 'url';
        songUrl.value = memory.song_url || '';
        urlLabel.append(songUrl);
        form.append(urlLabel);
    }

    let photoInput;
    if (memory.kind === 'music' || memory.kind === 'dedication') {
        const photoLabel = document.createElement('label');
        photoLabel.className = 'field-label';
        photoLabel.textContent = memory.image_path ? 'Cambiar foto (opcional)' : 'Añadir foto (opcional)';
        photoInput = document.createElement('input');
        photoInput.type = 'file';
        photoInput.accept = 'image/*';
        photoInput.className = 'file-input';
        photoLabel.append(photoInput);
        form.append(photoLabel);
    }

    const actions = document.createElement('div');
    actions.className = 'memory-edit-actions';
    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'action-btn';
    save.textContent = 'Guardar cambios ♡';
    const cancel = createMemoryButton('Cancelar', 'memory-action-btn', () => {
        editingMemoryId = null;
        renderMusic();
        renderDiary();
        renderDedications();
    });
    actions.append(save, cancel);
    const status = document.createElement('p');
    status.className = 'form-status';
    status.setAttribute('role', 'status');
    form.append(actions, status);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const newTitle = title.value.trim();
        const newContent = content.value.trim();
        const rawUrl = songUrl ? songUrl.value.trim() : '';
        const safeUrl = safeHttpUrl(rawUrl);
        const file = photoInput && photoInput.files && photoInput.files[0];

        if (!supabaseReady) {
            setStatus(status, 'No se pudo conectar con los recuerdos compartidos.');
            return;
        }
        if (!newContent || (memory.kind !== 'diary' && !newTitle)) {
            setStatus(status, 'Completa el título y el texto antes de guardar.');
            return;
        }
        if (rawUrl && !safeUrl) {
            setStatus(status, 'Revisa el enlace de la canción.');
            return;
        }

        save.disabled = true;
        setStatus(status, 'Guardando cambios...');
        let uploadedPath = '';
        try {
            if (file) uploadedPath = await uploadSharedPhoto(file, memory.kind === 'dedication' ? 'dedications' : 'songs');
            const changes = { title: newTitle, content: newContent };
            if (memory.kind === 'music') changes.song_url = safeUrl || null;
            if (uploadedPath) changes.image_path = uploadedPath;
            await supabaseRequest('/rest/v1/memories?id=eq.' + encodeURIComponent(memory.id), {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
                body: JSON.stringify(changes)
            });

            const oldImagePath = memory.image_path;
            Object.assign(memory, changes);
            editingMemoryId = null;
            renderMusic();
            renderDiary();
            renderDedications();
            if (uploadedPath && oldImagePath) {
                try { await deleteSharedPhoto(oldImagePath); } catch { /* El recuerdo conserva su foto nueva. */ }
            }
            setStatus(statusForMemory(memory), 'Cambios guardados para todos 🤍');
        } catch (error) {
            if (uploadedPath) {
                try { await deleteSharedPhoto(uploadedPath); } catch { /* Se conserva el error original. */ }
            }
            setStatus(status, error.message || 'No se pudieron guardar los cambios.');
        } finally {
            save.disabled = false;
        }
    });
    card.replaceChildren(form);
}

// --- VISTA DE NUESTRA MÚSICA ---
const musicForm = document.getElementById('music-form');
const musicList = document.getElementById('music-list');
const musicEmpty = document.getElementById('music-empty');
const musicStatus = document.getElementById('music-status');
const songPhotoInput = document.getElementById('song-photo');
const songPhotoPreview = document.getElementById('song-photo-preview');
let photoPreviewUrl = '';

if (songPhotoInput && songPhotoPreview) {
    songPhotoInput.addEventListener('change', () => {
        if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
        const file = songPhotoInput.files && songPhotoInput.files[0];
        songPhotoPreview.replaceChildren();
        songPhotoPreview.hidden = !file;
        if (!file) return;

        photoPreviewUrl = URL.createObjectURL(file);
        const preview = document.createElement('img');
        preview.className = 'preview-image';
        preview.alt = 'Vista previa de la foto elegida';
        preview.src = photoPreviewUrl;
        songPhotoPreview.append(preview);
    });
}

function renderMusic() {
    if (!musicList || !musicEmpty) return;
    const songs = sharedMemories.filter(memory => memory.kind === 'music');
    musicList.replaceChildren();
    musicEmpty.hidden = songs.length > 0;

    songs.forEach(song => {
        const card = document.createElement('article');
        card.className = 'music-entry';
        const layout = document.createElement('div');
        layout.className = 'music-entry-main';

        const cover = document.createElement('div');
        cover.className = 'music-entry-cover';
        const imageUrl = publicPhotoUrl(song.image_path);
        if (imageUrl) {
            const image = document.createElement('img');
            image.className = 'music-photo';
            image.src = imageUrl;
            image.alt = 'Foto para el recuerdo musical: ' + (song.title || 'canción');
            image.loading = 'lazy';
            cover.append(image);
        } else {
            const placeholder = document.createElement('div');
            placeholder.className = 'music-photo-placeholder';
            placeholder.setAttribute('aria-hidden', 'true');
            placeholder.textContent = '♫';
            cover.append(placeholder);
        }
        layout.append(cover);

        const details = document.createElement('div');
        details.className = 'music-entry-content';

        const title = document.createElement('h3');
        title.textContent = song.title || 'Nuestra canción';
        details.append(title);

        if (song.content) {
            const note = document.createElement('p');
            note.textContent = song.content;
            details.append(note);
        }

        const songUrl = safeHttpUrl(song.song_url);
        const playerInfo = songPlayerInfo(songUrl);
        const player = document.createElement('div');
        player.className = 'music-player';
        if (playerInfo && playerInfo.type !== 'link') {
            player.classList.add('music-player-' + playerInfo.type);
            const playerLabel = document.createElement('span');
            playerLabel.className = 'music-player-label';
            playerLabel.textContent = 'Escucha aquí ♫';
            player.append(playerLabel);

            if (playerInfo.type === 'audio') {
                const audio = document.createElement('audio');
                audio.className = 'music-player-audio';
                audio.controls = true;
                audio.preload = 'none';
                audio.src = playerInfo.src;
                audio.setAttribute('aria-label', 'Reproducir ' + (song.title || 'la canción'));
                player.append(audio);
            } else {
                const iframe = document.createElement('iframe');
                iframe.className = 'music-player-embed';
                iframe.src = playerInfo.src;
                iframe.title = 'Reproductor de ' + (song.title || 'la canción');
                iframe.loading = 'lazy';
                iframe.referrerPolicy = 'strict-origin-when-cross-origin';
                iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
                iframe.allowFullscreen = true;
                if (playerInfo.height) iframe.height = String(playerInfo.height);
                player.append(iframe);
            }
            details.append(player);
        } else {
            const notice = document.createElement('p');
            notice.className = 'music-player-notice';
            notice.textContent = songUrl
                ? 'Este enlace abre la canción en su servicio. También puedes reproducir enlaces de YouTube, Spotify o archivos de audio.'
                : 'Añade un enlace de YouTube, Spotify o un archivo de audio para escucharla aquí.';
            details.append(notice);
        }

        if (songUrl) {
            const link = document.createElement('a');
            link.className = 'song-link';
            link.href = songUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = playerInfo ? playerInfo.linkLabel : 'Escuchar esta canción ♫';
            details.append(link);
        }

        details.append(makeDateElement(song.created_at));
        renderMemoryActions(song, details);
        layout.append(details);
        card.append(layout);
        musicList.append(card);
    });
}

if (musicForm) {
    musicForm.addEventListener('submit', async event => {
        event.preventDefault();
        const title = document.getElementById('song-title').value.trim();
        const note = document.getElementById('song-note').value.trim();
        const file = songPhotoInput && songPhotoInput.files && songPhotoInput.files[0];
        const rawUrl = document.getElementById('song-url').value.trim();
        const submitButton = musicForm.querySelector('button[type="submit"]');

        if (!supabaseReady) {
            setStatus(musicStatus, 'Falta conectar Supabase. Sigue los pasos de SUPABASE_SETUP.md para activar los recuerdos compartidos.');
            return;
        }
        if (!title || !note || !file) {
            setStatus(musicStatus, 'Completa el nombre, el texto y elige una foto.');
            return;
        }
        const safeUrl = safeHttpUrl(rawUrl);
        if (rawUrl && !safeUrl) {
            setStatus(musicStatus, 'Revisa el enlace de la canción.');
            return;
        }

        if (submitButton) submitButton.disabled = true;
        setStatus(musicStatus, 'Preparando y guardando su recuerdo...');
        try {
            const imagePath = await uploadSharedPhoto(file, 'songs');
            await supabaseRequest('/rest/v1/memories', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify({
                    kind: 'music',
                    title,
                    content: note,
                    song_url: safeUrl || null,
                    image_path: imagePath
                })
            });

            musicForm.reset();
            if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
            photoPreviewUrl = '';
            if (songPhotoPreview) {
                songPhotoPreview.replaceChildren();
                songPhotoPreview.hidden = true;
            }
            setStatus(musicStatus, 'Guardado para que puedan verlo desde cualquier dispositivo 🤍');
            try {
                await loadSharedMemories();
            } catch {
                setStatus(musicStatus, 'La canción quedó guardada. Recarga la página para ver la lista actualizada 🤍');
            }
        } catch (error) {
            setStatus(musicStatus, error.message || 'No se pudo guardar la canción y su foto.');
        } finally {
            if (submitButton) submitButton.disabled = false;
        }
    });
}

// --- VISTA DEL DIARIO ---
const diaryForm = document.getElementById('diary-form');
const diaryList = document.getElementById('diary-list');
const diaryEmpty = document.getElementById('diary-empty');
const diaryStatus = document.getElementById('diary-status');

function renderDiary() {
    if (!diaryList || !diaryEmpty) return;
    const entries = sharedMemories.filter(memory => memory.kind === 'diary');
    diaryList.replaceChildren();
    diaryEmpty.hidden = entries.length > 0;

    entries.forEach(entry => {
        const card = document.createElement('article');
        card.className = 'diary-entry';
        const heading = document.createElement('div');
        heading.className = 'diary-entry-heading';

        const title = document.createElement('h3');
        title.textContent = entry.title || 'Un recuerdo nuestro';
        heading.append(title, makeDateElement(entry.created_at));

        const body = document.createElement('p');
        body.textContent = entry.content || '';
        card.append(heading, body);
        renderDiaryReactions(entry, card);
        renderMemoryActions(entry, card);
        diaryList.append(card);
    });
}

if (diaryForm) {
    diaryForm.addEventListener('submit', async event => {
        event.preventDefault();
        const title = document.getElementById('diary-title').value.trim();
        const content = document.getElementById('diary-entry').value.trim();
        const submitButton = diaryForm.querySelector('button[type="submit"]');

        if (!supabaseReady) {
            setStatus(diaryStatus, 'Falta conectar Supabase. Sigue los pasos de SUPABASE_SETUP.md para activar los recuerdos compartidos.');
            return;
        }
        if (!content) {
            setStatus(diaryStatus, 'Escribe algo antes de guardar el recuerdo.');
            return;
        }

        if (submitButton) submitButton.disabled = true;
        setStatus(diaryStatus, 'Guardando en nuestro diario...');
        try {
            await supabaseRequest('/rest/v1/memories', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify({
                    kind: 'diary',
                    title,
                    content,
                    song_url: null,
                    image_path: null
                })
            });
            diaryForm.reset();
            setStatus(diaryStatus, 'Tu recuerdo quedó guardado para los dos 🤍');
            try {
                await loadSharedMemories();
                await loadGardenFlowers();
            } catch {
                setStatus(diaryStatus, 'El registro quedó guardado. Recarga la página para ver la lista actualizada 🤍');
            }
        } catch (error) {
            setStatus(diaryStatus, error.message || 'No se pudo guardar el registro.');
        } finally {
            if (submitButton) submitButton.disabled = false;
        }
    });
}

// --- VISTA Y PUBLICACIÓN DE DEDICATORIAS ---
const dedicationForm = document.getElementById('dedication-form');
const dedicationList = document.getElementById('dedication-list');
const dedicationEmpty = document.getElementById('dedication-empty');
const dedicationStatus = document.getElementById('dedication-status');
const dedicationPhotoInput = document.getElementById('dedication-photo');
const dedicationPhotoPreview = document.getElementById('dedication-photo-preview');
let dedicationPreviewUrl = '';

if (dedicationPhotoInput && dedicationPhotoPreview) {
    dedicationPhotoInput.addEventListener('change', () => {
        if (dedicationPreviewUrl) URL.revokeObjectURL(dedicationPreviewUrl);
        const file = dedicationPhotoInput.files && dedicationPhotoInput.files[0];
        dedicationPhotoPreview.replaceChildren();
        dedicationPhotoPreview.hidden = !file;
        if (!file) return;
        dedicationPreviewUrl = URL.createObjectURL(file);
        const image = document.createElement('img');
        image.className = 'preview-image';
        image.alt = 'Vista previa de la foto de la dedicatoria';
        image.src = dedicationPreviewUrl;
        dedicationPhotoPreview.append(image);
    });
}

function renderDedications() {
    if (!dedicationList || !dedicationEmpty) return;
    const dedications = sharedMemories.filter(memory => memory.kind === 'dedication');
    dedicationList.replaceChildren();
    dedicationEmpty.hidden = dedications.length > 0;

    dedications.forEach(dedication => {
        const card = document.createElement('article');
        card.className = 'dedication-entry';
        const imageUrl = publicPhotoUrl(dedication.image_path);
        if (imageUrl) {
            const image = document.createElement('img');
            image.className = 'dedication-photo';
            image.src = imageUrl;
            image.alt = 'Foto para la dedicatoria: ' + (dedication.title || 'poema');
            image.loading = 'lazy';
            card.append(image);
        }
        const title = document.createElement('h3');
        title.textContent = dedication.title || 'Una dedicatoria nuestra';
        const body = document.createElement('p');
        body.className = 'dedication-entry-text';
        body.textContent = dedication.content || '';
        card.append(title, body, makeDateElement(dedication.created_at));
        renderMemoryActions(dedication, card);
        dedicationList.append(card);
    });
}

if (dedicationForm) {
    dedicationForm.addEventListener('submit', async event => {
        event.preventDefault();
        const title = document.getElementById('dedication-title').value.trim();
        const content = document.getElementById('dedication-content').value.trim();
        const file = dedicationPhotoInput && dedicationPhotoInput.files && dedicationPhotoInput.files[0];
        const submitButton = dedicationForm.querySelector('button[type="submit"]');

        if (!supabaseReady) {
            setStatus(dedicationStatus, 'Falta conectar Supabase. Consulta SUPABASE_SETUP.md para activar las dedicatorias compartidas.');
            return;
        }
        if (!title || !content) {
            setStatus(dedicationStatus, 'Escribe un título y el poema antes de guardarlo.');
            return;
        }

        if (submitButton) submitButton.disabled = true;
        setStatus(dedicationStatus, 'Guardando su dedicatoria...');
        let imagePath = null;
        try {
            if (file) imagePath = await uploadSharedPhoto(file, 'dedications');
            await supabaseRequest('/rest/v1/memories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
                body: JSON.stringify({ kind: 'dedication', title, content, song_url: null, image_path: imagePath })
            });
            dedicationForm.reset();
            if (dedicationPreviewUrl) URL.revokeObjectURL(dedicationPreviewUrl);
            dedicationPreviewUrl = '';
            if (dedicationPhotoPreview) {
                dedicationPhotoPreview.replaceChildren();
                dedicationPhotoPreview.hidden = true;
            }
            setStatus(dedicationStatus, 'La dedicatoria quedó guardada para todos 🤍');
            try {
                await loadSharedMemories();
            } catch {
                setStatus(dedicationStatus, 'La dedicatoria quedó guardada. Recarga la página para verla 🤍');
            }
        } catch (error) {
            if (imagePath) {
                try { await deleteSharedPhoto(imagePath); } catch { /* Se conserva el error original. */ }
            }
            setStatus(dedicationStatus, error.message || 'No se pudo guardar la dedicatoria.');
        } finally {
            if (submitButton) submitButton.disabled = false;
        }
    });
}

async function initializeSharedMemories() {
    if (!supabaseReady) {
        const message = 'Conecta el proyecto Supabase para cargar y guardar recuerdos compartidos. Consulta SUPABASE_SETUP.md.';
        setStatus(diaryStatus, message);
        setStatus(musicStatus, message);
        setStatus(dedicationStatus, message);
        return;
    }

    setStatus(diaryStatus, 'Cargando recuerdos compartidos...');
    setStatus(musicStatus, 'Cargando recuerdos compartidos...');
    setStatus(dedicationStatus, 'Cargando dedicatorias compartidas...');
    try {
        await loadSharedMemories();
        setStatus(diaryStatus, 'Los registros se comparten con todos los visitantes.');
        setStatus(musicStatus, 'Las canciones y fotos se comparten con todos los visitantes.');
        setStatus(dedicationStatus, 'Las dedicatorias se comparten con todos los visitantes.');
    } catch (error) {
        setStatus(diaryStatus, error.message || 'No se pudieron cargar los registros compartidos.');
        setStatus(musicStatus, error.message || 'No se pudieron cargar las canciones compartidas.');
        setStatus(dedicationStatus, error.message || 'No se pudieron cargar las dedicatorias compartidas.');
    }
}

initializeSharedMemories();
if (supabaseReady) {
    // Actualiza las pestañas que siguen abiertas para que reciban nuevas publicaciones.
    setInterval(() => {
        loadSharedMemories().catch(() => {});
    }, 30000);
}
updateTimer();
setInterval(updateTimer, 1000);
setInterval(updateReunionTimer, 1000);

// --- GALERÍA COMPARTIDA DE FOTOS Y VIDEOS ---
const galleryBucket = 'shared-gallery';
const galleryForm = document.getElementById('gallery-form');
const galleryFileInput = document.getElementById('gallery-file');
const galleryPreview = document.getElementById('gallery-preview');
const galleryList = document.getElementById('gallery-list');
const galleryEmpty = document.getElementById('gallery-empty');
const galleryStatus = document.getElementById('gallery-status');
let galleryItems = [];
let galleryPreviewUrl = '';
let editingGalleryId = null;

const galleryPathPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|mp4|webm|mov)$/i;

function publicGalleryUrl(path) {
    if (!galleryPathPattern.test(String(path || ''))) return '';
    return supabaseUrl + '/storage/v1/object/public/' + galleryBucket + '/'
        + String(path).split('/').map(encodeURIComponent).join('/');
}

async function uploadGalleryMedia(file) {
    if (!file) throw new Error('Elige una foto o un video.');
    let body;
    let contentType;
    let mediaType;
    let extension;

    if (file.type.startsWith('image/')) {
        body = await compressPhoto(file);
        contentType = 'image/jpeg';
        mediaType = 'image';
        extension = 'jpg';
    } else {
        const videoExtensions = {
            'video/mp4': 'mp4',
            'video/webm': 'webm',
            'video/quicktime': 'mov'
        };
        const fileExtension = String(file.name || '').split('.').pop().toLowerCase();
        contentType = videoExtensions[file.type] ? file.type : '';
        extension = videoExtensions[file.type] || (['mp4', 'webm', 'mov'].includes(fileExtension) ? fileExtension : '');
        if (!extension || (file.type && !Object.keys(videoExtensions).includes(file.type))) {
            throw new Error('Elige una foto o un video MP4, WebM o MOV.');
        }
        if (file.size > 50 * 1024 * 1024) {
            throw new Error('El video debe pesar 50 MB o menos.');
        }
        if (!contentType) {
            contentType = extension === 'mov' ? 'video/quicktime' : 'video/' + extension;
        }
        mediaType = 'video';
        body = file;
    }

    const path = crypto.randomUUID() + '.' + extension;
    await supabaseRequest('/storage/v1/object/' + galleryBucket + '/' + path, {
        method: 'POST',
        headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
        body
    });
    return { path, mediaType };
}

async function deleteGalleryMedia(path) {
    if (!galleryPathPattern.test(String(path || ''))) return;
    await supabaseRequest('/storage/v1/object/' + galleryBucket, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] })
    });
}

async function loadGalleryItems() {
    const rows = await supabaseRequest(
        '/rest/v1/gallery_items?select=id,title,content,media_path,media_type,created_at&order=created_at.desc&limit=150'
    );
    galleryItems = Array.isArray(rows) ? rows : [];
    renderGallery();
}

function renderGalleryMedia(item, className) {
    const url = publicGalleryUrl(item.media_path);
    if (!url) return null;
    if (item.media_type === 'video') {
        const video = document.createElement('video');
        video.className = className;
        video.src = url;
        video.controls = true;
        video.preload = 'metadata';
        video.playsInline = true;
        video.setAttribute('aria-label', 'Video: ' + (item.title || 'recuerdo'));
        return video;
    }
    const image = document.createElement('img');
    image.className = className;
    image.src = url;
    image.alt = item.title ? 'Foto: ' + item.title : 'Foto de nuestra galería';
    image.loading = 'lazy';
    return image;
}

function renderGallery() {
    if (!galleryList || !galleryEmpty) return;
    galleryList.replaceChildren();
    galleryEmpty.hidden = galleryItems.length > 0;

    galleryItems.forEach(item => {
        const card = document.createElement('article');
        card.className = 'gallery-entry';
        const media = renderGalleryMedia(item, 'gallery-media');
        if (media) card.append(media);
        const body = document.createElement('div');
        body.className = 'gallery-entry-body';

        if (editingGalleryId === item.id) {
            renderGalleryEditor(item, body);
        } else {
            const title = document.createElement('h3');
            title.textContent = item.title || 'Un momento nuestro';
            const caption = document.createElement('p');
            caption.textContent = item.content || '';
            body.append(title);
            if (item.content) body.append(caption);
            body.append(makeDateElement(item.created_at));

            const actions = document.createElement('div');
            actions.className = 'memory-actions';
            actions.append(
                createMemoryButton('Editar ✎', 'memory-action-btn', () => {
                    editingGalleryId = item.id;
                    renderGallery();
                }),
                createMemoryButton('Borrar ×', 'memory-action-btn danger', async () => {
                    if (!window.confirm('¿Quieres borrar este recuerdo de la galería para todos?')) return;
                    setStatus(galleryStatus, 'Borrando recuerdo...');
                    try {
                        await supabaseRequest('/rest/v1/gallery_items?id=eq.' + encodeURIComponent(item.id), {
                            method: 'DELETE',
                            headers: { 'Prefer': 'return=minimal' }
                        });
                        galleryItems = galleryItems.filter(entry => entry.id !== item.id);
                        renderGallery();
                        try {
                            await deleteGalleryMedia(item.media_path);
                            setStatus(galleryStatus, 'El recuerdo se borró de la página para todos.');
                        } catch {
                            setStatus(galleryStatus, 'El recuerdo ya no aparece en la galería; no se pudo limpiar su archivo de almacenamiento.');
                        }
                    } catch (error) {
                        setStatus(galleryStatus, error.message || 'No se pudo borrar el recuerdo.');
                    }
                })
            );
            body.append(actions);
        }
        card.append(body);
        galleryList.append(card);
    });
}

function renderGalleryEditor(item, container) {
    const form = document.createElement('form');
    form.className = 'memory-edit-form';

    const titleLabel = document.createElement('label');
    titleLabel.className = 'field-label';
    titleLabel.textContent = 'Título';
    const title = document.createElement('input');
    title.type = 'text';
    title.maxLength = 100;
    title.value = item.title || '';
    title.required = true;
    titleLabel.append(title);

    const captionLabel = document.createElement('label');
    captionLabel.className = 'field-label';
    captionLabel.textContent = 'Descripción (opcional)';
    const caption = document.createElement('textarea');
    caption.rows = 4;
    caption.maxLength = 1500;
    caption.value = item.content || '';
    captionLabel.append(caption);

    const fileLabel = document.createElement('label');
    fileLabel.className = 'field-label';
    fileLabel.textContent = 'Cambiar foto o video (opcional)';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*,video/mp4,video/webm,video/quicktime';
    file.className = 'file-input';
    fileLabel.append(file);
    const hint = document.createElement('p');
    hint.className = 'helper-text';
    hint.textContent = 'Al elegir un archivo nuevo, reemplazará el que está publicado.';
    const actions = document.createElement('div');
    actions.className = 'memory-edit-actions';
    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'action-btn';
    save.textContent = 'Guardar cambios ♡';
    const cancel = createMemoryButton('Cancelar', 'memory-action-btn', () => {
        editingGalleryId = null;
        renderGallery();
    });
    actions.append(save, cancel);
    const status = document.createElement('p');
    status.className = 'form-status';
    status.setAttribute('role', 'status');
    form.append(titleLabel, captionLabel, fileLabel, hint, actions, status);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const newTitle = title.value.trim();
        if (!newTitle) {
            setStatus(status, 'Escribe un título para este recuerdo.');
            return;
        }
        save.disabled = true;
        setStatus(status, 'Guardando cambios...');
        let uploaded = null;
        try {
            if (file.files && file.files[0]) uploaded = await uploadGalleryMedia(file.files[0]);
            const changes = { title: newTitle, content: caption.value.trim() };
            if (uploaded) {
                changes.media_path = uploaded.path;
                changes.media_type = uploaded.mediaType;
            }
            await supabaseRequest('/rest/v1/gallery_items?id=eq.' + encodeURIComponent(item.id), {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
                body: JSON.stringify(changes)
            });
            const oldPath = item.media_path;
            Object.assign(item, changes);
            editingGalleryId = null;
            renderGallery();
            if (uploaded) {
                try { await deleteGalleryMedia(oldPath); } catch { /* La publicación ya usa el archivo nuevo. */ }
            }
            setStatus(galleryStatus, 'Cambios guardados para todos 🤍');
        } catch (error) {
            if (uploaded) {
                try { await deleteGalleryMedia(uploaded.path); } catch { /* Se conserva el error original. */ }
            }
            setStatus(status, error.message || 'No se pudieron guardar los cambios.');
            save.disabled = false;
        }
    });
    container.append(form);
}

function clearGalleryPreview() {
    if (galleryPreviewUrl) URL.revokeObjectURL(galleryPreviewUrl);
    galleryPreviewUrl = '';
    if (galleryPreview) {
        galleryPreview.replaceChildren();
        galleryPreview.hidden = true;
    }
}

if (galleryFileInput && galleryPreview) {
    galleryFileInput.addEventListener('change', () => {
        clearGalleryPreview();
        const file = galleryFileInput.files && galleryFileInput.files[0];
        if (!file) return;
        galleryPreviewUrl = URL.createObjectURL(file);
        const preview = file.type.startsWith('video/') ? document.createElement('video') : document.createElement('img');
        preview.className = 'preview-image';
        if (preview.tagName === 'VIDEO') {
            preview.controls = true;
            preview.preload = 'metadata';
        } else {
            preview.alt = 'Vista previa del recuerdo';
        }
        preview.src = galleryPreviewUrl;
        galleryPreview.hidden = false;
        galleryPreview.append(preview);
    });
}

if (galleryForm) {
    galleryForm.addEventListener('submit', async event => {
        event.preventDefault();
        const title = document.getElementById('gallery-title').value.trim();
        const content = document.getElementById('gallery-caption').value.trim();
        const file = galleryFileInput && galleryFileInput.files && galleryFileInput.files[0];
        const submit = galleryForm.querySelector('button[type="submit"]');
        if (!supabaseReady) {
            setStatus(galleryStatus, 'Conecta Supabase para guardar la galería compartida.');
            return;
        }
        if (!title || !file) {
            setStatus(galleryStatus, 'Escribe un título y elige una foto o video.');
            return;
        }

        submit.disabled = true;
        setStatus(galleryStatus, 'Preparando y guardando su recuerdo...');
        let uploaded = null;
        try {
            uploaded = await uploadGalleryMedia(file);
            await supabaseRequest('/rest/v1/gallery_items', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
                body: JSON.stringify({
                    title,
                    content,
                    media_path: uploaded.path,
                    media_type: uploaded.mediaType
                })
            });
            galleryForm.reset();
            clearGalleryPreview();
            setStatus(galleryStatus, 'El recuerdo quedó guardado en su galería para todos 🤍');
            try { await loadGalleryItems(); } catch {
                setStatus(galleryStatus, 'El recuerdo quedó guardado. Recarga la página para verlo 🤍');
            }
        } catch (error) {
            if (uploaded) {
                try { await deleteGalleryMedia(uploaded.path); } catch { /* Se conserva el error original. */ }
            }
            setStatus(galleryStatus, error.message || 'No se pudo guardar el recuerdo.');
        } finally {
            submit.disabled = false;
        }
    });
}

// --- CACHORRO VIRTUAL COMPARTIDO Y PREGUNTAS DIARIAS ---
const petStatus = document.getElementById('pet-status');
const petQuestionStatus = document.getElementById('pet-question-status');
const petDailyQuestionsContainer = document.getElementById('pet-daily-questions');
const petNameForm = document.getElementById('pet-name-form');
const petFeedButton = document.getElementById('pet-feed');
const petExerciseButton = document.getElementById('pet-exercise');
const petSpeechBubble = document.getElementById('pet-speech-bubble');
const petExpressionBubble = document.getElementById('pet-expression-bubble');
const petActionEffect = document.getElementById('pet-action-effect');
const petAnswerHistoryList = document.getElementById('pet-answer-history');
const petAnswerHistoryStatus = document.getElementById('pet-answer-history-status');
const petAnswerHistoryCount = document.getElementById('pet-answer-history-count');
const petAnswerHistoryMore = document.getElementById('pet-answer-history-more');
let sharedPet = null;
let petAnswerHistory = [];
let petHistoryHasMore = false;
let petHistoryLoadingMore = false;
let petAnswerSubmitting = false;
let petControlsEnabled = false;
let renderedPetQuestionDate = '';
let renderedPetQuestionSignature = '';
let petSpeechTimer = null;
let petActionTimer = null;
let petActionBusy = false;
let currentPetAction = '';
let lastPetSpeechKey = '';
const petHistoryPageSize = 20;
const petDailyQuestionLimit = 5;
const petResponsesPerQuestion = 2;

const petGreetings = [
    '¡Hola, mis humanos favoritos!', '¡Guau, mis dos personas especiales!', '¡Buenos días, familia bonita!',
    '¡Hola, mis amores!', '¡Aquí está su cachorrito feliz!', '¡Hola, mis compañeros de aventuras!',
    '¡Buenas, mis corazones favoritos!', '¡Guau, mis personitas lindas!', '¡Hola, los mejores humanos del mundo!',
    '¡Guau, mi familia de dos!', '¡Ey, mis personas queridas!', '¡Llegó su bebé de cuatro patitas!',
    '¡Hola, mis abrazos favoritos!', '¡Guau, mis cuidadores más tiernos!', '¡Buenos días, mis dos soles!',
    '¡Hola, mi equipo favorito!', '¡Aquí estoy, familia preciosa!', '¡Guau, mis consentidores favoritos!',
    '¡Hola, mis cuidadores de corazón!', '¡Buenas, mis dos estrellas!', '¡Ya despertó su bolita de pelo!',
    '¡Hola, mis humanos adorados!', '¡Guau, mis compañeros favoritos!', '¡Aquí está su cachorro enamorado!'
];

const petLoveMessages = [
    'Los quiero con todo mi corazón perruno.', 'Me hacen sentir el cachorro más querido del mundo.',
    'Ustedes son mi lugar seguro, aunque a veces estemos lejos.', 'Mi colita se mueve cada vez que pienso en ustedes.',
    'Con ustedes, hasta una siestita parece una aventura.', 'Me encanta ser su pequeño compañero de vida.',
    'Les guardo un montón de besitos con mi hocico.', 'Su cariño es mejor que todos mis premios.',
    'Yo los elegiría como mi familia en cualquier vida.', 'Soy pequeñito, pero mi amor por ustedes es enorme.',
    'Su voz es mi canción favorita.', 'Los extraño cuando no están y los quiero siempre.',
    'Mi corazón hace guau-guau por ustedes.', 'Gracias por cuidarme con tanto amor.',
    'Ustedes vuelven bonito hasta un día cualquiera.', 'Me siento afortunado de tenerlos a los dos.',
    'Su amor me llena la pancita y el corazón.', 'Quiero acompañarlos en todos sus días.',
    'Mis patitas siempre quieren ir hacia ustedes.', 'Guardo un abrazo peludito para cuando se vean.',
    'Los adoro más que a mis juguetes favoritos.', 'Con ustedes siempre siento que estoy en casa.'
];

const petLoveClosings = [
    '¿Me regalan una caricia virtual?', '¡Les mando lamiditas y un guau!', '¿Jugamos juntos cuando puedan?',
    '¡No olviden que soy su bebé peludo!', 'Les mando un abrazo con mi colita.', '¿Me cuentan algo bonito hoy?',
    'Voy a soñar con los dos esta noche.', '¡Guau de amor para mi familia!',
    '¿Me dan una rascadita detrás de la oreja?', 'Mi colita va a seguir moviéndose por ustedes.',
    '¡Perrito feliz, humanos felices!', 'Gracias por ser mi hogar.',
    'Les dejo un besito en cada mejilla.', '¿Compartimos una siestita imaginaria?',
    '¡Los quiero de aquí hasta la luna!'
];

// 24 saludos x 22 frases cariñosas x 15 cierres = 7,920 mensajes distintos.
const petOverweightMessages = [
    '¡Ay, estoy muy gordito! ¿Hacemos ejercicio juntitos? 🐾',
    'Mi pancita ya está muy grande; creo que hoy toca mover las patitas 🤍',
    '¡Me estoy poniendo bien gordito! Una caminata suave me vendría bien.',
    'Ya pasé los 20 kg y estoy muy gordito. ¿Salimos a pasear?',
    'Mi pancita está enorme; quiero correr un ratito con ustedes.',
    'Estoy muy rellenito; ¡hora de hacer ejercicio y jugar!',
    '¡Guau! Estoy muy gordito. ¿Me acompañan con unos pasitos?',
    'Mi cuerpito está pesadito; una sesión de ejercicio me ayudará 🐾'
];

const petUnderweightMessages = [
    '¡Estoy muy flaco! ¿Me ayudan con una porción de comida y mucho cariño? 🤍',
    'Peso menos de 3 kg y estoy muy flaquito; quiero comer rico.',
    'Me veo muy flaquito; ¿me dan comidita y me mandan muchos mimos?',
    '¡Guau, estoy muy delgado! Necesito comidita y palabras bonitas.',
    'Mi pancita está vacía y estoy muy flaco; una comida me vendría genial.',
    'Me estoy quedando muy flaquita; ¿jugamos después de comer?',
    '¡Estoy muy flaquito! Cuídenme con comida rica y mucho amor.',
    'Peso poquito y estoy muy delgadito; gracias por ayudarme a cuidarme.'
];

const petQuestionTopics = [
    'nuestro primer saludo', 'nuestras primeras conversaciones', 'la primera vez que nos reímos juntos',
    'nuestros mensajes de buenos días', 'nuestras llamadas que se alargan', 'un abrazo que todavía esperamos',
    'nuestros planes para el futuro', 'las canciones que nos dedicamos', 'nuestras bromas favoritas',
    'una tarde tranquila a tu lado', 'las veces que nos apoyamos', 'nuestros apodos cariñosos',
    'un día que nos sorprendió', 'nuestros sueños compartidos', 'un paseo que hicimos juntos',
    'nuestros videojuegos y partidas', 'las noches hablando antes de dormir', 'un detalle pequeño que me diste',
    'la primera foto que guardamos', 'nuestros momentos a distancia', 'la comida que disfrutamos juntos',
    'una película que vimos', 'nuestros planes para una cita', 'una conversación importante',
    'la forma en que nos conocimos', 'nuestro primer te quiero', 'una risa que nos contagió',
    'nuestros saludos al despertar', 'una promesa que nos hicimos', 'nuestros momentos de ternura',
    'una sorpresa que preparamos', 'un lugar que queremos visitar', 'las palabras que nos animan',
    'una tarde de lluvia juntos', 'nuestros mensajes inesperados', 'una celebración que compartimos',
    'nuestros silencios cómodos', 'un reto que superamos', 'nuestro primer recuerdo favorito',
    'una meta que queremos cumplir', 'las cosas que nos dan risa', 'nuestros días más sencillos',
    'una aventura que soñamos', 'un gesto que me hace sentir querido', 'nuestras conversaciones profundas',
    'las veces que nos extrañamos', 'una fotografía que nos encanta', 'un regalo hecho con cariño',
    'nuestros planes para vernos', 'una costumbre que compartimos', 'una noche especial',
    'una palabra que usamos mucho', 'nuestros momentos de confianza', 'una idea que inventamos juntos',
    'las pequeñas formas de cuidarnos', 'una fecha que recordamos', 'nuestro futuro hogar imaginario',
    'una canción que nos representa', 'nuestros momentos más espontáneos', 'una charla que cambió mi día',
    'una tradición que podríamos crear', 'la manera en que nos despedimos', 'una ilusión que compartimos',
    'nuestros recuerdos más dulces'
];

const petQuestionPatterns = [
    '¿Qué recuerdo de {topic} te gustaría revivir conmigo?',
    '¿Qué detalle de {topic} te hace sonreír todavía?',
    '¿Qué emoción aparece primero cuando piensas en {topic}?',
    '¿Qué canción pondrías de fondo para recordar {topic}?',
    '¿Qué foto guardarías para representar {topic}?',
    '¿Qué palabra describe mejor {topic} para ti?',
    '¿Qué parte de {topic} te sorprendió más?',
    '¿Qué le contarías a nuestro yo del futuro sobre {topic}?',
    '¿Cómo describirías {topic} a alguien que no conoce nuestra historia?',
    '¿Qué pequeño detalle de {topic} nunca quieres olvidar?',
    '¿Qué te gustaría repetir exactamente de {topic}?',
    '¿Qué aprendiste de mí gracias a {topic}?',
    '¿Qué fue lo más tierno de {topic}?',
    '¿Qué momento de {topic} te gustaría enmarcar?',
    '¿Qué color representa {topic} en tu corazón?',
    '¿Qué título le pondrías a un capítulo sobre {topic}?',
    '¿Qué risa recuerdas cuando piensas en {topic}?',
    '¿Qué te gustaría agradecerme sobre {topic}?',
    '¿Qué hizo especial {topic} para ti?',
    '¿Qué te gustaría cambiar o mejorar de {topic} la próxima vez?',
    '¿Qué sensación te gustaría conservar de {topic}?',
    '¿Qué personaje de una película nos recordaría {topic}?',
    '¿Qué comida compartirías mientras recordamos {topic}?',
    '¿Qué lugar sería perfecto para revivir {topic}?',
    '¿Qué parte de {topic} contarías primero a nuestros amigos?',
    '¿Qué frase nuestra combina con {topic}?',
    '¿Qué te hizo sentir más cerca de mí en {topic}?',
    '¿Qué te gustaría que yo recuerde siempre de {topic}?',
    '¿Qué objeto podría simbolizar {topic}?',
    '¿Qué sorpresa pequeña habría hecho aún más bonito {topic}?',
    '¿Qué fue lo más inesperado de {topic}?',
    '¿Qué aprendimos juntos durante {topic}?',
    '¿Qué deseo pedirías para nuestra próxima versión de {topic}?',
    '¿Qué sonido o canción te trae de vuelta a {topic}?',
    '¿Qué parte de {topic} te gustaría mostrar en un álbum?',
    '¿Qué te hizo sentir orgulloso de nosotros en {topic}?',
    '¿Qué nombre cariñoso le pondrías a {topic}?',
    '¿Qué te gustaría susurrarme al recordar {topic}?',
    '¿Qué momento de {topic} te dio más paz?',
    '¿Qué detalle de {topic} solo nosotros entendemos?',
    '¿Qué harías para celebrar otra vez {topic}?',
    '¿Qué fue lo más divertido de {topic}?',
    '¿Qué te gustaría descubrir conmigo a partir de {topic}?',
    '¿Qué promesa bonita nace cuando piensas en {topic}?',
    '¿Qué pequeño plan harías para repetir {topic}?',
    '¿Qué fue lo más valiente que hicimos en {topic}?',
    '¿Qué palabra te gustaría escuchar de mí durante {topic}?',
    '¿Qué parte de {topic} se siente como hogar?',
    '¿Qué te habría gustado fotografiar de {topic}?',
    '¿Qué momento de {topic} guardarías en una cajita?',
    '¿Qué aprendiste sobre mi forma de querer en {topic}?',
    '¿Qué historia graciosa contarías de {topic}?',
    '¿Qué abrazo de {topic} recuerdas o imaginas?',
    '¿Qué gesto mío te conmovió durante {topic}?',
    '¿Qué te gustaría que hagamos diferente en {topic} la próxima vez?',
    '¿Qué te gustaría escribir en una nota sobre {topic}?',
    '¿Qué escena de nuestra historia se parece a {topic}?',
    '¿Qué te hizo pensar “qué suerte tenerte” en {topic}?',
    '¿Qué pequeño regalo simbolizaría {topic}?',
    '¿Qué consejo cariñoso nos darías sobre {topic}?',
    '¿Qué parte de {topic} te gustaría vivir sin mirar el reloj?',
    '¿Qué te gustaría que sintiera yo al recordar {topic}?',
    '¿Qué recuerdo de {topic} te gustaría contarme otra vez?',
    '¿Qué aprendiste sobre nosotros al vivir {topic}?',
    '¿Qué haría que {topic} fuera todavía más nuestro?',
    '¿Qué momento de {topic} te gustaría convertir en tradición?',
    '¿Qué gesto de cariño acompañaría perfectamente {topic}?',
    '¿Qué deseo pedirías para nosotros después de {topic}?',
    '¿Qué detalle de {topic} te gustaría agradecer hoy?',
    '¿Qué te gustaría escuchar de mí al terminar {topic}?',
    '¿Qué imagen aparece en tu mente cuando recuerdas {topic}?',
    '¿Qué parte de {topic} te gustaría repetir mañana?',
    '¿Qué te gustaría llevar contigo de {topic} para siempre?',
    '¿Qué hizo que {topic} se sintiera único?',
    '¿Qué momento de {topic} te gustaría guardar en una carta?',
    '¿Qué te gustaría inventar juntos inspirado en {topic}?',
    '¿Qué emoción te gustaría compartir conmigo durante {topic}?',
    '¿Qué detalle de {topic} merece una celebración pequeñita?',
    '¿Qué te gustaría prometerme al recordar {topic}?',
    '¿Qué parte de {topic} te gustaría volver a agradecer?',
    '¿Qué nombre pondrías a una foto de {topic}?'
];

const dailyPetQuestionCount = petQuestionTopics.length * petQuestionPatterns.length;
const dailyPetQuestions = petQuestionPatterns.flatMap(pattern =>
    petQuestionTopics.map(topic => pattern.replace('{topic}', topic))
);

function petDayKey() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Pacific/Galapagos',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const values = {};
    parts.forEach(part => { if (part.type !== 'literal') values[part.type] = part.value; });
    return values.year + '-' + values.month + '-' + values.day;
}

function getDailyPetQuestions() {
    const dayNumber = Math.floor(Date.parse(petDayKey() + 'T00:00:00Z') / 86400000);
    const startIndex = ((dayNumber * 3721 + 1019) % dailyPetQuestionCount + dailyPetQuestionCount) % dailyPetQuestionCount;
    return Array.from({ length: petDailyQuestionLimit }, (_, offset) =>
        dailyPetQuestions[(startIndex + offset) % dailyPetQuestionCount]
    );
}

function petAnswerHistorySort(entries) {
    return entries.sort((a, b) => {
        const byDate = String(b.answered_on).localeCompare(String(a.answered_on));
        if (byDate) return byDate;
        const byQuestion = Number(a.question_index || 1) - Number(b.question_index || 1);
        if (byQuestion) return byQuestion;
        const byResponse = Number(a.response_index || 1) - Number(b.response_index || 1);
        if (byResponse) return byResponse;
        return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
}

function todayPetAnswersSignature() {
    const today = petDayKey();
    return petAnswerHistory
        .filter(entry => String(entry.answered_on).slice(0, 10) === today)
        .map(entry => [entry.id, entry.question_index || 1, entry.response_index || 1].join(':'))
        .sort()
        .join('|');
}

function petAnswersForQuestion(questionIndex) {
    const today = petDayKey();
    return petAnswerHistory
        .filter(entry => String(entry.answered_on).slice(0, 10) === today && Number(entry.question_index || 1) === questionIndex)
        .sort((a, b) => Number(a.response_index || 1) - Number(b.response_index || 1));
}

function renderDailyPetQuestions({ preserveDrafts = true, skipQuestionIndex = null } = {}) {
    if (!petDailyQuestionsContainer) return;
    const drafts = new Map();
    if (preserveDrafts) {
        petDailyQuestionsContainer.querySelectorAll('.pet-response-form').forEach(form => {
            const questionIndex = Number(form.dataset.questionIndex);
            if (questionIndex === skipQuestionIndex) return;
            drafts.set(questionIndex, {
                responder: form.querySelector('[name="responder_name"]')?.value || '',
                answer: form.querySelector('[name="answer"]')?.value || ''
            });
        });
    }

    const prompts = getDailyPetQuestions();
    const fragment = document.createDocumentFragment();
    prompts.forEach((prompt, index) => {
        const questionIndex = index + 1;
        const answers = petAnswersForQuestion(questionIndex);
        const card = document.createElement('article');
        card.className = 'pet-daily-question';
        const heading = document.createElement('span');
        heading.className = 'pet-daily-question-heading';
        heading.textContent = 'Pregunta ' + questionIndex + ' de ' + petDailyQuestionLimit;
        const question = document.createElement('p');
        question.className = 'pet-question';
        question.textContent = prompt;
        const answerList = document.createElement('div');
        answerList.className = 'pet-daily-responses';
        answers.forEach(entry => {
            const response = document.createElement('div');
            response.className = 'pet-daily-response';
            const byline = document.createElement('strong');
            const responseIndex = Number(entry.response_index || 1);
            byline.textContent = 'Respuesta ' + responseIndex + ' de ' + petResponsesPerQuestion + ' · ' + String(entry.responder_name || 'Anónimo');
            const text = document.createElement('p');
            text.textContent = entry.answer;
            response.append(byline, text);
            answerList.append(response);
        });
        card.append(heading, question, answerList);

        if (answers.length < petResponsesPerQuestion) {
            const form = document.createElement('form');
            form.className = 'entry-form pet-response-form';
            form.dataset.questionIndex = String(questionIndex);
            const nameId = 'pet-responder-' + questionIndex;
            const answerId = 'pet-answer-' + questionIndex;
            const nameLabel = document.createElement('label');
            nameLabel.className = 'field-label';
            nameLabel.htmlFor = nameId;
            nameLabel.textContent = 'Quién responde · espacio ' + (answers.length + 1) + ' de ' + petResponsesPerQuestion;
            const nameInput = document.createElement('input');
            nameInput.id = nameId;
            nameInput.name = 'responder_name';
            nameInput.type = 'text';
            nameInput.maxLength = 40;
            nameInput.placeholder = 'Escribe tu nombre';
            nameInput.required = true;
            const answerLabel = document.createElement('label');
            answerLabel.className = 'field-label';
            answerLabel.htmlFor = answerId;
            answerLabel.textContent = 'Su respuesta';
            const answerInput = document.createElement('textarea');
            answerInput.id = answerId;
            answerInput.name = 'answer';
            answerInput.rows = 3;
            answerInput.maxLength = 500;
            answerInput.placeholder = 'Cuéntense algo bonito…';
            answerInput.required = true;
            const submit = document.createElement('button');
            submit.className = 'action-btn';
            submit.type = 'submit';
            submit.textContent = 'Guardar respuesta ✨';
            submit.disabled = !petControlsEnabled || petAnswerSubmitting;
            nameInput.disabled = !petControlsEnabled || petAnswerSubmitting;
            answerInput.disabled = !petControlsEnabled || petAnswerSubmitting;
            const draft = drafts.get(questionIndex);
            if (draft) {
                nameInput.value = draft.responder;
                answerInput.value = draft.answer;
            }
            form.append(nameLabel, nameInput, answerLabel, answerInput, submit);
            form.addEventListener('submit', event => handlePetAnswerSubmit(form, event));
            card.append(form);
        } else {
            const complete = document.createElement('p');
            complete.className = 'pet-daily-complete';
            complete.textContent = '¡Pregunta completada! Ganaron una porción para el cachorro. Pueden completar hasta cinco al día 🦴';
            card.append(complete);
        }
        fragment.append(card);
    });
    petDailyQuestionsContainer.replaceChildren(fragment);
    renderedPetQuestionDate = petDayKey();
    renderedPetQuestionSignature = todayPetAnswersSignature();
}

function renderDailyPetQuestionsIfChanged() {
    const today = petDayKey();
    const signature = todayPetAnswersSignature();
    if (renderedPetQuestionDate !== today) {
        renderDailyPetQuestions({ preserveDrafts: false });
    } else if (renderedPetQuestionSignature !== signature) {
        renderDailyPetQuestions();
    }
}

function daysBetweenPetDates(start, end) {
    if (!start || !end) return 0;
    const first = Date.parse(String(start).slice(0, 10) + 'T00:00:00Z');
    const last = Date.parse(String(end).slice(0, 10) + 'T00:00:00Z');
    if (!Number.isFinite(first) || !Number.isFinite(last)) return 0;
    return Math.max(0, Math.floor((last - first) / 86400000));
}

function currentPetWeight(pet, today) {
    const weightValue = Number(pet && pet.weight_kg);
    const savedWeight = Number.isFinite(weightValue) ? weightValue : 4;
    const lastFedOn = pet && pet.last_fed_on;
    const weightUpdatedOn = pet && pet.weight_updated_on || lastFedOn;
    const missedDays = Math.max(
        0,
        daysBetweenPetDates(lastFedOn, today) - daysBetweenPetDates(lastFedOn, weightUpdatedOn)
    );
    return Math.max(0, savedWeight - missedDays * 0.12);
}

function petMessageSeed(slot, band) {
    const value = String(slot) + ':' + band;
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
    }
    return hash >>> 0;
}

function seededPetRandom(seed) {
    let value = seed >>> 0;
    return () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
}

function updatePetSpeech(weight) {
    if (!petSpeechBubble || currentPetAction) return;
    const band = weight > 20 ? 'overweight' : weight < 3 ? 'underweight' : 'affection';
    const interval = 4 * 60 * 60 * 1000;
    const slot = Math.floor(Date.now() / interval);
    const messageKey = String(slot) + ':' + band;
    if (messageKey === lastPetSpeechKey && petSpeechBubble.textContent.trim()) return;

    const random = seededPetRandom(petMessageSeed(slot, band));
    const pick = lines => lines[Math.floor(random() * lines.length)];
    let message;
    if (band === 'overweight') {
        message = pick(petOverweightMessages);
    } else if (band === 'underweight') {
        message = pick(petUnderweightMessages);
    } else {
        message = pick(petGreetings) + ' ' + pick(petLoveMessages) + ' ' + pick(petLoveClosings);
    }
    lastPetSpeechKey = messageKey;
    petSpeechBubble.textContent = message;
}

function schedulePetSpeechRefresh() {
    if (petSpeechTimer) clearTimeout(petSpeechTimer);
    const interval = 4 * 60 * 60 * 1000;
    const untilNextSlot = interval - (Date.now() % interval) + 50;
    petSpeechTimer = setTimeout(() => {
        petSpeechTimer = null;
        if (sharedPet) updatePetSpeech(currentPetWeight(sharedPet, petDayKey()));
        schedulePetSpeechRefresh();
    }, untilNextSlot);
}

function startPetActionAnimation(action) {
    const figure = document.getElementById('pet-figure');
    if (!figure) return;
    if (petActionTimer) clearTimeout(petActionTimer);
    currentPetAction = action;
    petActionBusy = true;
    figure.classList.remove('is-eating', 'is-exercising');
    figure.classList.add('is-' + action);
    if (petActionEffect) {
        petActionEffect.textContent = action === 'eating' ? '🦴' : '🐾';
        petActionEffect.hidden = false;
    }
    setPetExpression(action === 'eating' ? 'happy' : 'excited');
    if (petSpeechBubble) {
        petSpeechBubble.textContent = action === 'eating'
            ? '¡Ñam, ñam! Gracias por cuidarme 🤍'
            : '¡A mover las patitas! ¡Vamos juntitos! 🐾';
    }
    if (petFeedButton) petFeedButton.disabled = true;
    if (petExerciseButton) petExerciseButton.disabled = true;
    petActionTimer = setTimeout(() => {
        figure.classList.remove('is-eating', 'is-exercising');
        if (petActionEffect) petActionEffect.hidden = true;
        currentPetAction = '';
        petActionBusy = false;
        lastPetSpeechKey = '';
        renderPet();
    }, 5000);
}

function renderPet() {
    if (!sharedPet) return;
    const today = petDayKey();
    const name = String(sharedPet.name || 'Nube');
    const outfits = ['none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown', 'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou'];
    const outfit = outfits.includes(sharedPet.outfit) ? sharedPet.outfit : 'none';
    const scenes = ['garden', 'beach', 'forest', 'sunset', 'clouds', 'cafe', 'flower-field'];
    const scene = scenes.includes(sharedPet.scene) ? sharedPet.scene : 'garden';
    const figure = document.getElementById('pet-figure');
    const nameDisplay = document.getElementById('pet-name-display');
    const nameInput = document.getElementById('pet-name-input');
    const weightDisplay = document.getElementById('pet-weight');
    const foodDisplay = document.getElementById('pet-food');
    const mood = document.getElementById('pet-mood');
    const fedToday = sharedPet.last_fed_on === today;
    const alreadyExercised = sharedPet.last_exercised_on === today;
    const foodCount = Math.max(0, Number(sharedPet.food_count) || 0);
    const weight = currentPetWeight(sharedPet, today);

    if (figure) {
        figure.dataset.outfit = outfit;
        figure.dataset.scene = scene;
    }
    if (nameDisplay) nameDisplay.textContent = name;
    if (nameInput && document.activeElement !== nameInput) nameInput.value = name;
    if (weightDisplay) weightDisplay.textContent = weight.toFixed(1) + ' kg';
    if (foodDisplay) foodDisplay.textContent = foodCount + (foodCount === 1 ? ' porción' : ' porciones');
    updatePetSpeech(weight);
    updatePetExpression(weight);
    if (!petSpeechTimer) schedulePetSpeechRefresh();
    renderDailyPetQuestionsIfChanged();
    if (petFeedButton) {
        petFeedButton.disabled = !petControlsEnabled || petActionBusy || foodCount < 1;
        petFeedButton.textContent = foodCount < 1 ? 'Sin porciones 🍖' : 'Dar de comer 🦴';
    }
    if (petExerciseButton) {
        petExerciseButton.disabled = !petControlsEnabled || petActionBusy || alreadyExercised;
        petExerciseButton.textContent = alreadyExercised ? 'Ejercicio listo hoy 🤍' : 'Ejercicio 🐾';
    }
    if (mood) {
        if (daysBetweenPetDates(sharedPet.last_fed_on, today) >= 2) {
            mood.textContent = 'Tiene mucha hambre; completar una pregunta le dará comida 🥺';
        } else if (weight > 20) {
            mood.textContent = 'Aviso cariñoso: está un poquito rellenito; un paseo suave le sentaría bien 🤍';
        } else if (weight < 3) {
            mood.textContent = 'Aviso cariñoso: está más delgadito; denle mucho amor y cuídenlo con ternura 🤍';
        } else if (foodCount > 0) {
            mood.textContent = '¡Tiene porciones! Puede comer todas las que quieran darle 🦴';
        } else if (fedToday) {
            mood.textContent = 'Está feliz y descansando; cuando tengan porciones puede comer otra vez 🤍';
        } else {
            mood.textContent = 'Está esperando que contesten juntitos ✨';
        }
    }
    document.querySelectorAll('[data-pet-outfit]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.petOutfit === outfit));
    });
    document.querySelectorAll('[data-pet-scene]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.petScene === scene));
    });
}

async function loadPetState() {
    const rows = await supabaseRequest(
        '/rest/v1/shared_pet?select=id,name,weight_kg,food_count,last_fed_on,last_exercised_on,weight_updated_on,last_answered_on,last_answer,outfit,scene&id=eq.1&limit=1'
    );
    sharedPet = Array.isArray(rows) ? rows[0] || null : null;
    renderPet();
    if (virtualHouse) checkHouseMilestones();
}

function formatPetHistoryDate(value) {
    const date = new Date(String(value).slice(0, 10) + 'T12:00:00');
    return new Intl.DateTimeFormat('es-EC', {
        timeZone: 'Pacific/Galapagos',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    }).format(date);
}

function renderPetAnswerHistory() {
    if (!petAnswerHistoryList) return;
    petAnswerHistoryList.replaceChildren();
    if (petAnswerHistoryCount) {
        const count = petAnswerHistory.length;
        petAnswerHistoryCount.textContent = count + (count === 1 ? ' respuesta guardada' : ' respuestas guardadas');
    }
    if (petAnswerHistory.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'pet-history-empty';
        empty.textContent = 'Todavía no hay respuestas. La primera quedará guardada aquí 🤍';
        petAnswerHistoryList.append(empty);
    } else {
        petAnswerHistory.forEach(entry => {
            const item = document.createElement('li');
            item.className = 'pet-history-entry';
            const date = document.createElement('time');
            date.className = 'pet-history-date';
            date.dateTime = String(entry.answered_on).slice(0, 10);
            date.textContent = formatPetHistoryDate(entry.answered_on);
            const question = document.createElement('p');
            question.className = 'pet-history-question';
            question.textContent = entry.question;
            const responseMeta = document.createElement('p');
            responseMeta.className = 'pet-history-meta';
            responseMeta.textContent = 'Pregunta ' + Number(entry.question_index || 1) + ' · Respuesta ' + Number(entry.response_index || 1) + ' de ' + petResponsesPerQuestion + ' · ' + String(entry.responder_name || 'Anónimo');
            const answer = document.createElement('p');
            answer.className = 'pet-history-answer';
            answer.textContent = entry.answer;
            item.append(date, responseMeta, question, answer);
            petAnswerHistoryList.append(item);
        });
    }
    if (petAnswerHistoryMore) {
        petAnswerHistoryMore.hidden = !petHistoryHasMore;
        petAnswerHistoryMore.disabled = petHistoryLoadingMore;
        petAnswerHistoryMore.textContent = petHistoryLoadingMore ? 'Cargando…' : 'Ver respuestas anteriores';
    }
}

function petHistorySetupHint(error) {
    if (error && (error.status === 404 || error.status === 406)) {
        return 'Falta actualizar el historial. Ejecuta supabase/expand-pet-daily-questions.sql en Supabase > SQL Editor.';
    }
    return (error && error.message ? error.message : 'No se pudo cargar el historial.') + ' Ejecuta supabase/expand-pet-daily-questions.sql en Supabase > SQL Editor si aún no lo has hecho.';
}

async function loadPetAnswerHistory({ older = false } = {}) {
    if (!supabaseReady || !petAnswerHistoryList) return;
    if (older && (petHistoryLoadingMore || !petHistoryHasMore || petAnswerHistory.length === 0)) return;
    if (older) {
        petHistoryLoadingMore = true;
        renderPetAnswerHistory();
    }
    try {
        const oldestDate = petAnswerHistory.length
            ? String(petAnswerHistory[petAnswerHistory.length - 1].answered_on).slice(0, 10)
            : '';
        const filter = older && oldestDate ? '&answered_on=lt.' + encodeURIComponent(oldestDate) : '';
        const rows = await supabaseRequest(
            '/rest/v1/pet_answer_history?select=id,question,answer,answered_on,created_at,question_index,response_index,responder_name' + filter +
            '&order=answered_on.desc,question_index.asc,response_index.asc&limit=' + petHistoryPageSize
        );
        const fetched = Array.isArray(rows) ? rows : [];
        if (older) {
            const byId = new Map(petAnswerHistory.concat(fetched).map(entry => [entry.id, entry]));
            petAnswerHistory = petAnswerHistorySort(Array.from(byId.values()));
        } else {
            const byId = new Map(fetched.concat(petAnswerHistory).map(entry => [entry.id, entry]));
            petAnswerHistory = petAnswerHistorySort(Array.from(byId.values()));
        }
        petHistoryHasMore = fetched.length === petHistoryPageSize;
        if (petAnswerHistoryStatus) petAnswerHistoryStatus.textContent = '';
        renderPetAnswerHistory();
        renderDailyPetQuestionsIfChanged();
    } catch (error) {
        if (petAnswerHistoryStatus) petAnswerHistoryStatus.textContent = petHistorySetupHint(error);
        if (!older) renderPetAnswerHistory();
    } finally {
        petHistoryLoadingMore = false;
        renderPetAnswerHistory();
    }
}

if (petAnswerHistoryMore) {
    petAnswerHistoryMore.addEventListener('click', () => loadPetAnswerHistory({ older: true }));
}
async function savePetChanges(changes, successMessage) {
    await supabaseRequest('/rest/v1/shared_pet?id=eq.1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
        body: JSON.stringify(changes)
    });
    sharedPet = Object.assign({}, sharedPet, changes);
    renderPet();
    if (virtualHouse) {
        renderVirtualHouse();
        checkHouseMilestones();
    }
    setStatus(petStatus, successMessage);
}

if (petNameForm) {
    petNameForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!sharedPet || !supabaseReady) return;
        const input = document.getElementById('pet-name-input');
        const name = input.value.trim();
        if (!name) {
            setStatus(petStatus, 'Escriban un nombre para su cachorro.');
            return;
        }
        const button = petNameForm.querySelector('button[type="submit"]');
        button.disabled = true;
        setStatus(petStatus, 'Guardando su nombre...');
        try {
            await savePetChanges({ name }, '¡Qué bonito nombre! Ya quedó guardado para ambos 🤍');
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo guardar el nombre.');
        } finally {
            button.disabled = false;
        }
    });
}

document.querySelectorAll('[data-pet-outfit]').forEach(button => {
    button.addEventListener('click', async () => {
        if (!sharedPet || !supabaseReady) return;
        document.querySelectorAll('[data-pet-outfit]').forEach(item => { item.disabled = true; });
        try {
            await savePetChanges({ outfit: button.dataset.petOutfit }, 'Su ropita quedó guardada para los dos 🎀');
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo guardar la ropita.');
        } finally {
            document.querySelectorAll('[data-pet-outfit]').forEach(item => { item.disabled = false; });
        }
    });
});

document.querySelectorAll('[data-pet-scene]').forEach(button => {
    button.addEventListener('click', async () => {
        if (!sharedPet || !supabaseReady) return;
        document.querySelectorAll('[data-pet-scene]').forEach(item => { item.disabled = true; });
        try {
            await savePetChanges({ scene: button.dataset.petScene }, '¡Nuevo escenario guardado para los dos! ✨');
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo guardar el escenario.');
        } finally {
            document.querySelectorAll('[data-pet-scene]').forEach(item => { item.disabled = false; });
        }
    });
});

async function handlePetAnswerSubmit(form, event) {
    event.preventDefault();
    if (!sharedPet || !supabaseReady || petAnswerSubmitting) return;
    const questionIndex = Number(form.dataset.questionIndex);
    const nameInput = form.querySelector('[name="responder_name"]');
    const answerInput = form.querySelector('[name="answer"]');
    const responderName = nameInput.value.trim();
    const answer = answerInput.value.trim();
    if (responderName.length < 1) {
        setStatus(petQuestionStatus, 'Escriban el nombre de quien responde 🤍');
        return;
    }
    if (answer.length < 3) {
        setStatus(petQuestionStatus, 'Escriban una respuesta un poquito más larga 🤍');
        return;
    }
    const today = petDayKey();
    const savedAnswers = petAnswersForQuestion(questionIndex);
    if (questionIndex < 1 || questionIndex > petDailyQuestionLimit || savedAnswers.length >= petResponsesPerQuestion) {
        setStatus(petQuestionStatus, 'Esta pregunta ya tiene sus dos espacios ocupados. Elijan otra de las cinco 🤍');
        await loadPetAnswerHistory();
        return;
    }
    const responseIndex = savedAnswers.length + 1;
    const question = getDailyPetQuestions()[questionIndex - 1];
    const foodCount = Math.max(0, Number(sharedPet.food_count) || 0);
    petAnswerSubmitting = true;
    document.querySelectorAll('.pet-response-form button').forEach(button => { button.disabled = true; });
    setStatus(petQuestionStatus, 'Guardando la respuesta de ' + responderName + '…');
    try {
        const rows = await supabaseRequest('/rest/v1/pet_answer_history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
            body: JSON.stringify({
                question,
                answer,
                answered_on: today,
                question_index: questionIndex,
                response_index: responseIndex,
                responder_name: responderName
            })
        });
        const savedEntry = Array.isArray(rows) ? rows[0] : null;
        if (savedEntry) {
            const byId = new Map([savedEntry, ...petAnswerHistory].map(entry => [entry.id, entry]));
            petAnswerHistory = petAnswerHistorySort(Array.from(byId.values()));
            renderPetAnswerHistory();
            renderDailyPetQuestions({ skipQuestionIndex: questionIndex });
        } else {
            await loadPetAnswerHistory();
        }
        if (responseIndex === petResponsesPerQuestion) sharedPet.food_count = foodCount + 1;
        sharedPet.last_answered_on = today;
        sharedPet.last_answer = answer;
        renderPet();
        setStatus(petQuestionStatus, responseIndex === petResponsesPerQuestion
            ? '¡Pregunta completada! Ganaron una porción para su cachorrito. Cada una de las cinco preguntas da una 🦴'
            : '¡Respuesta guardada! Falta la segunda respuesta; al completar esta pregunta ganarán una porción 🤍');
    } catch (error) {
        if (error.status === 409) {
            await Promise.all([loadPetState().catch(() => {}), loadPetAnswerHistory()]);
            setStatus(petQuestionStatus, 'Ese espacio se completó hace un momento. Revisen las respuestas y usen el espacio que sigue 🤍');
        } else if (error.status === 400 || error.status === 404 || error.status === 406) {
            setStatus(petQuestionStatus, 'No se pudo guardar. Ejecuta supabase/expand-pet-daily-questions.sql en Supabase > SQL Editor y vuelve a intentarlo.');
        } else {
            setStatus(petQuestionStatus, error.message || 'No se pudo guardar la respuesta.');
        }
    } finally {
        petAnswerSubmitting = false;
        renderDailyPetQuestions();
        renderPet();
    }
}

if (petDailyQuestionsContainer) {
    renderDailyPetQuestions({ preserveDrafts: false });
}

if (petFeedButton) {
    petFeedButton.addEventListener('click', async () => {
        if (!sharedPet || !supabaseReady || petActionBusy) return;
        const today = petDayKey();
        const foodCount = Math.max(0, Number(sharedPet.food_count) || 0);
        if (foodCount < 1) {
            renderPet();
            return;
        }
        petActionBusy = true;
        renderPet();
        setStatus(petStatus, 'Dándole su comida...');
        const weight = currentPetWeight(sharedPet, today) + 0.2;
        let saved = false;
        try {
            await savePetChanges({
                food_count: foodCount - 1,
                last_fed_on: today,
                weight_updated_on: today,
                weight_kg: Number(weight.toFixed(2))
            }, '¡Qué bien cuidado! Su pancita está contenta 🐶🤍');
            saved = true;
            startPetActionAnimation('eating');
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo guardar la comida.');
        } finally {
            if (!saved) {
                petActionBusy = false;
                renderPet();
            }
        }
    });
}

if (petExerciseButton) {
    petExerciseButton.addEventListener('click', async () => {
        if (!sharedPet || !supabaseReady || petActionBusy) return;
        const today = petDayKey();
        if (sharedPet.last_exercised_on === today) {
            renderPet();
            return;
        }
        petActionBusy = true;
        renderPet();
        setStatus(petStatus, '¡A correr y mover las patitas! 🐾');
        const weight = Math.max(0, currentPetWeight(sharedPet, today) - 0.1);
        const changes = {
            weight_kg: Number(weight.toFixed(2)),
            last_exercised_on: today,
            weight_updated_on: today
        };
        let saved = false;
        try {
            const rows = await supabaseRequest(
                '/rest/v1/shared_pet?id=eq.1&or=(last_exercised_on.is.null,last_exercised_on.neq.' + today + ')',
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
                    body: JSON.stringify(changes)
                }
            );
            if (!Array.isArray(rows) || rows.length === 0) {
                await loadPetState();
                setStatus(petStatus, '¡Ya hizo ejercicio por hoy! Mañana vuelven a pasear 🤍');
                return;
            }
            sharedPet = Object.assign({}, sharedPet, changes);
            renderPet();
            setStatus(petStatus, '¡Qué bien! Bajó un poquito de peso con su paseo 🐶🤍');
            saved = true;
            startPetActionAnimation('exercising');
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo guardar el ejercicio.');
        } finally {
            if (!saved) {
                petActionBusy = false;
                renderPet();
            }
        }
    });
}

async function initializeGallery() {
    if (!supabaseReady) {
        setStatus(galleryStatus, 'Conecta Supabase para activar la galería compartida.');
        return;
    }
    setStatus(galleryStatus, 'Cargando recuerdos de la galería...');
    try {
        await loadGalleryItems();
        setStatus(galleryStatus, 'Las fotos y los videos se comparten con todos los visitantes.');
    } catch (error) {
        setStatus(galleryStatus, (error.message || 'No se pudo cargar la galería.') + ' Ejecuta supabase/add-gallery-and-pet.sql en Supabase > SQL Editor.');
    }
}

function setPetControlsEnabled(enabled) {
    petControlsEnabled = enabled;
    document.querySelectorAll('#pet-name-input, #pet-name-form button, [data-pet-outfit], [data-pet-scene]').forEach(control => {
        control.disabled = !enabled;
    });
    if (petDailyQuestionsContainer) {
        petDailyQuestionsContainer.querySelectorAll('input, textarea, button').forEach(control => {
            control.disabled = !enabled || petAnswerSubmitting;
        });
    }
    if (!enabled && petFeedButton) petFeedButton.disabled = true;
    if (!enabled && petExerciseButton) petExerciseButton.disabled = true;
    if (enabled) renderPet();
}
async function initializePet() {
    setPetControlsEnabled(false);
    if (!supabaseReady) {
        setStatus(petStatus, 'Conecta Supabase para guardar el cachorro compartido.');
        setStatus(petQuestionStatus, 'La pregunta diaria estará disponible al conectar Supabase.');
        return;
    }
    setStatus(petStatus, 'Despertando a su cachorrito...');
    setStatus(petQuestionStatus, 'Cargando la pregunta de hoy...');
    try {
        await loadPetState();
        if (!sharedPet) throw new Error('No se encontró el cachorro compartido.');
        await loadPetAnswerHistory();
        setPetControlsEnabled(true);
        setStatus(petStatus, 'El nombre, la ropita y sus cuidados se comparten entre ustedes 🤍');
        setStatus(petQuestionStatus, 'Respondan hasta cinco preguntas de hoy; cada una tiene dos espacios y da una porción cuando responden ambos 🤍');
    } catch (error) {
        const message = (error.message || 'No se pudo cargar el cachorro.') + ' Ejecuta supabase/add-gallery-and-pet.sql en Supabase > SQL Editor.';
        setStatus(petStatus, message);
        setStatus(petQuestionStatus, 'La pregunta y la comida estarán listas cuando el cachorro quede conectado.');
    }
}


// --- REACCIONES, SONIDOS, JARDÍN Y CASA COMPARTIDOS ---
const diaryReactionChoices = ['🤍', '🥰', '😂', '🥺', '🌷'];

function renderDiaryReactions(entry, card) {
    const reactions = entry.reactions && typeof entry.reactions === 'object' ? entry.reactions : {};
    const bar = document.createElement('div');
    bar.className = 'diary-reactions';
    bar.setAttribute('aria-label', 'Reacciones al recuerdo');
    diaryReactionChoices.forEach(emoji => {
        const count = Math.max(0, Number(reactions[emoji]) || 0);
        const button = createMemoryButton(emoji + (count ? ' ' + count : ''), 'diary-reaction-btn', async () => {
            button.disabled = true;
            try {
                await supabaseRequest('/rest/v1/rpc/add_diary_reaction', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ p_memory_id: entry.id, p_emoji: emoji })
                });
                await loadSharedMemories();
            } catch (error) {
                setStatus(diaryStatus, error.message || 'No se pudo guardar la reacción.');
                button.disabled = false;
            }
        });
        button.setAttribute('aria-label', count ? emoji + ', ' + count + ' reacciones' : 'Reaccionar con ' + emoji);
        bar.append(button);
    });
    card.append(bar);
}

let siteAudioContext = null;
let siteSoundEnabled = getStoredValue('ferxanaSoundsEnabled') !== 'false';
let nextButtonSound = 0;
let gardenMusicEnabled = false;
let gardenMusicNodes = [];
let gardenMusicTimer = null;

function getAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!siteAudioContext) siteAudioContext = new AudioContextClass();
    if (siteAudioContext.state === 'suspended') siteAudioContext.resume().catch(() => {});
    return siteAudioContext;
}

function playSoftButtonSound() {
    const context = getAudioContext();
    if (!context) return;
    const presets = [
        { frequency: 680, end: 490, duration: .11, type: 'sine' },
        { frequency: 820, end: 650, duration: .085, type: 'triangle' },
        { frequency: 560, end: 760, duration: .13, type: 'sine' }
    ];
    const sound = presets[nextButtonSound % presets.length];
    nextButtonSound += 1;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = sound.type;
    oscillator.frequency.setValueAtTime(sound.frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(sound.end, now + sound.duration);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.035, now + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, now + sound.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + sound.duration + .015);
}

function playPuppyBark(context, startAt, pitch, volume) {
    const bark = context.createOscillator();
    const barkFilter = context.createBiquadFilter();
    const barkGain = context.createGain();
    bark.type = 'sawtooth';
    bark.frequency.setValueAtTime(pitch, startAt);
    bark.frequency.exponentialRampToValueAtTime(Math.max(75, pitch * .48), startAt + .095);
    bark.frequency.exponentialRampToValueAtTime(Math.max(90, pitch * .65), startAt + .17);
    barkFilter.type = 'lowpass';
    barkFilter.frequency.setValueAtTime(1250, startAt);
    barkFilter.frequency.exponentialRampToValueAtTime(720, startAt + .18);
    barkGain.gain.setValueAtTime(.0001, startAt);
    barkGain.gain.exponentialRampToValueAtTime(volume, startAt + .014);
    barkGain.gain.exponentialRampToValueAtTime(.0001, startAt + .19);
    bark.connect(barkFilter);
    barkFilter.connect(barkGain);
    barkGain.connect(context.destination);
    bark.start(startAt);
    bark.stop(startAt + .205);

    const noiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * .16), context.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let index = 0; index < noiseData.length; index += 1) {
        noiseData[index] = (Math.random() * 2 - 1) * (1 - index / noiseData.length);
    }
    const noise = context.createBufferSource();
    const noiseFilter = context.createBiquadFilter();
    const noiseGain = context.createGain();
    noise.buffer = noiseBuffer;
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 1050;
    noiseGain.gain.setValueAtTime(.0001, startAt);
    noiseGain.gain.exponentialRampToValueAtTime(volume * .38, startAt + .012);
    noiseGain.gain.exponentialRampToValueAtTime(.0001, startAt + .15);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(context.destination);
    noise.start(startAt);
    noise.stop(startAt + .16);
}

function playPetEatingSound() {
    const context = getAudioContext();
    if (!context) return;
    const now = context.currentTime;
    playPuppyBark(context, now, 285, .035);
    playPuppyBark(context, now + .2, 245, .03);
    const bell = context.createOscillator();
    const bellGain = context.createGain();
    bell.type = 'sine';
    bell.frequency.setValueAtTime(880, now + .42);
    bell.frequency.exponentialRampToValueAtTime(660, now + .72);
    bellGain.gain.setValueAtTime(.0001, now + .42);
    bellGain.gain.exponentialRampToValueAtTime(.018, now + .47);
    bellGain.gain.exponentialRampToValueAtTime(.0001, now + .74);
    bell.connect(bellGain);
    bellGain.connect(context.destination);
    bell.start(now + .42);
    bell.stop(now + .76);
}

function playPuppyExerciseSound() {
    const context = getAudioContext();
    if (!context) return;
    const now = context.currentTime;
    [0, .14, .28].forEach((offset, index) => {
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.type = index === 1 ? 'triangle' : 'sine';
        tone.frequency.setValueAtTime([190, 245, 310][index], now + offset);
        tone.frequency.exponentialRampToValueAtTime([115, 150, 190][index], now + offset + .085);
        gain.gain.setValueAtTime(.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(.035, now + offset + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, now + offset + .11);
        tone.connect(gain);
        gain.connect(context.destination);
        tone.start(now + offset);
        tone.stop(now + offset + .12);
    });
    [784, 988].forEach((frequency, index) => {
        const chime = context.createOscillator();
        const chimeGain = context.createGain();
        const start = now + .38 + index * .13;
        chime.type = 'sine';
        chime.frequency.value = frequency;
        chimeGain.gain.setValueAtTime(.0001, start);
        chimeGain.gain.exponentialRampToValueAtTime(.018, start + .018);
        chimeGain.gain.exponentialRampToValueAtTime(.0001, start + .2);
        chime.connect(chimeGain);
        chimeGain.connect(context.destination);
        chime.start(start);
        chime.stop(start + .21);
    });
}

function playTinyChime(frequencies, duration = .24) {
    const context = getAudioContext();
    if (!context) return;
    const now = context.currentTime;
    frequencies.forEach((frequency, index) => {
        const start = now + index * .075;
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.type = 'sine';
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(.0001, start);
        gain.gain.exponentialRampToValueAtTime(.02, start + .018);
        gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
        tone.connect(gain);
        gain.connect(context.destination);
        tone.start(start);
        tone.stop(start + duration + .01);
    });
}

function playHouseWoodTap() {
    const context = getAudioContext();
    if (!context) return;
    const now = context.currentTime;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(245, now);
    tone.frequency.exponentialRampToValueAtTime(125, now + .12);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.035, now + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + .15);
    tone.connect(gain);
    gain.connect(context.destination);
    tone.start(now);
    tone.stop(now + .16);
    playTinyChime([659, 784], .19);
}

function playButtonActionSound(button) {
    if (button.id === 'pet-feed') {
        playPetEatingSound();
    } else if (button.id === 'pet-exercise') {
        playPuppyExerciseSound();
    } else if (button.id === 'garden-water') {
        playTinyChime([523, 659, 784, 1046], .34);
    } else if (button.id === 'garden-show-message') {
        playTinyChime([659, 880, 1046], .3);
    } else if (button.classList.contains('garden-flower') || button.id === 'garden-restore') {
        playTinyChime([784, 1046, 1318], .28);
    } else if (button.id === 'garden-shovel') {
        playTinyChime([494, 587], .2);
    } else if (button.classList.contains('house-decoration-choice')) {
        playHouseWoodTap();
    } else if (button.classList.contains('house-placed-item')) {
        playTinyChime([740, 587], .2);
    } else {
        playSoftButtonSound();
    }
}

function syncSiteSoundButton() {
    const button = document.getElementById('site-sound-toggle');
    if (!button) return;
    button.setAttribute('aria-pressed', String(siteSoundEnabled));
    button.textContent = siteSoundEnabled ? 'Sonidos ASMR: activados 🔊' : 'Sonidos ASMR: apagados 🔇';
}

const siteSoundToggle = document.getElementById('site-sound-toggle');
if (siteSoundToggle) {
    syncSiteSoundButton();
    siteSoundToggle.addEventListener('click', () => {
        siteSoundEnabled = !siteSoundEnabled;
        setStoredValue('ferxanaSoundsEnabled', String(siteSoundEnabled));
        syncSiteSoundButton();
    });
}

document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('button');
    if (button && !button.disabled && siteSoundEnabled) playButtonActionSound(button);
}, true);

function stopGardenMusic() {
    gardenMusicEnabled = false;
    if (gardenMusicTimer) clearTimeout(gardenMusicTimer);
    gardenMusicTimer = null;
    gardenMusicNodes.forEach(node => {
        try { node.stop(); } catch { /* El sonido terminó antes de detenerse. */ }
        try { node.disconnect(); } catch { /* El nodo ya estaba desconectado. */ }
    });
    gardenMusicNodes = [];
    syncGardenMusicButton();
}

function playGardenChime() {
    if (!gardenMusicEnabled) return;
    const context = getAudioContext();
    if (!context) return;
    const now = context.currentTime;
    const frequencies = [523.25, 587.33, 659.25, 783.99, 880];
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequencies[Math.floor(Math.random() * frequencies.length)];
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.016, now + .16);
    gain.gain.exponentialRampToValueAtTime(.0001, now + 2.4);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 2.45);
    gardenMusicNodes.push(oscillator, gain);
    setTimeout(() => {
        gardenMusicNodes = gardenMusicNodes.filter(node => node !== oscillator && node !== gain);
        try { oscillator.disconnect(); gain.disconnect(); } catch { /* Los nodos ya se desconectaron. */ }
    }, 3000);
    gardenMusicTimer = setTimeout(playGardenChime, 2200 + Math.random() * 2800);
}

function syncGardenMusicButton() {
    const button = document.getElementById('garden-music-toggle');
    if (!button) return;
    button.setAttribute('aria-pressed', String(gardenMusicEnabled));
    button.textContent = gardenMusicEnabled ? 'Música tranquila del jardín: sonando ♫' : 'Música tranquila del jardín: apagada ♫';
}

const gardenMusicToggle = document.getElementById('garden-music-toggle');
if (gardenMusicToggle) {
    gardenMusicToggle.addEventListener('click', () => {
        if (gardenMusicEnabled) {
            stopGardenMusic();
            return;
        }
        const context = getAudioContext();
        if (!context) {
            setStatus(document.getElementById('garden-status'), 'Este navegador no permite reproducir la música ambiental.');
            return;
        }
        gardenMusicEnabled = true;
        const base = context.currentTime;
        [[130.81, .009], [196, .006], [261.63, .004]].forEach(([frequency, volume]) => {
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.value = frequency;
            gain.gain.value = volume;
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.start(base);
            gardenMusicNodes.push(oscillator, gain);
        });
        syncGardenMusicButton();
        playGardenChime();
    });
}

let gardenFlowers = [];
let gardenShovelMode = false;
let gardenBusy = false;
let selectedGardenFlowerId = null;
const gardenMemoryCache = new Map();
const gardenBed = document.getElementById('garden-bed');
const gardenPlants = document.getElementById('garden-plants');
const gardenEmpty = document.getElementById('garden-empty');
const gardenCount = document.getElementById('garden-count');
const gardenStatus = document.getElementById('garden-status');
const gardenShovelButton = document.getElementById('garden-shovel');
const gardenRestoreButton = document.getElementById('garden-restore');
const gardenShowMessageButton = document.getElementById('garden-show-message');
const gardenWaterButton = document.getElementById('garden-water');
const gardenMemoryMessage = document.getElementById('garden-memory-message');
const gardenMemoryTitle = document.getElementById('garden-memory-title');
const gardenMemoryDate = document.getElementById('garden-memory-date');
const gardenMemoryContent = document.getElementById('garden-memory-content');

function gardenMemoryForFlower(flower) {
    if (!flower) return null;
    return sharedMemories.find(memory => memory.id === flower.memory_id) || gardenMemoryCache.get(flower.memory_id) || null;
}

function gardenWaterHash(flowerId, day) {
    const value = String(flowerId) + ':' + String(day);
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function gardenFlowersToWater() {
    const today = petDayKey();
    const available = gardenFlowers.filter(flower => !flower.removed_at && flower.watered_on !== today);
    let due = available.filter(flower => gardenWaterHash(flower.id, today) % 100 < 30);
    if (!due.length && available.length) {
        const dayIndex = Math.floor(Date.parse(today + 'T00:00:00Z') / 86400000);
        due = [available[dayIndex % available.length]];
    }
    return due;
}

function renderGarden() {
    if (!gardenBed || !gardenPlants) return;
    const visibleFlowers = gardenFlowers.filter(flower => !flower.removed_at);
    const removedFlowers = gardenFlowers.filter(flower => flower.removed_at);
    const flowersToWater = gardenFlowersToWater();
    const flowersToWaterIds = new Set(flowersToWater.map(flower => flower.id));
    const selectedFlower = visibleFlowers.find(flower => flower.id === selectedGardenFlowerId) || null;
    if (!selectedFlower) selectedGardenFlowerId = null;
    const gardenColumns = window.matchMedia('(max-width: 700px)').matches ? 4 : 9;
    const gardenRows = Math.max(1, Math.ceil(visibleFlowers.length / gardenColumns));
    gardenBed.style.setProperty('--garden-scene-height', Math.max(470, 160 + gardenRows * 88 + 28) + 'px');
    gardenPlants.style.gridTemplateColumns = 'repeat(' + gardenColumns + ', minmax(0, 1fr))';
    gardenPlants.replaceChildren();
    if (gardenEmpty) gardenEmpty.hidden = visibleFlowers.length > 0;
    if (gardenCount) gardenCount.textContent = visibleFlowers.length + (visibleFlowers.length === 1 ? ' flor' : ' flores') + ' en su jardín · ' + flowersToWater.length + ' piden agua';
    if (gardenRestoreButton) gardenRestoreButton.disabled = gardenBusy || removedFlowers.length === 0;
    if (gardenShowMessageButton) gardenShowMessageButton.disabled = gardenBusy || !selectedFlower;
    if (gardenWaterButton) {
        gardenWaterButton.disabled = gardenBusy || flowersToWater.length === 0;
        gardenWaterButton.textContent = flowersToWater.length
            ? 'Dar agua a ' + flowersToWater.length + (flowersToWater.length === 1 ? ' flor 💧' : ' flores 💧')
            : 'Todas hidratadas hoy 🌿';
    }
    if (gardenShovelButton) {
        gardenShovelButton.disabled = gardenBusy || visibleFlowers.length === 0;
        gardenShovelButton.setAttribute('aria-pressed', String(gardenShovelMode));
        gardenShovelButton.textContent = gardenShovelMode ? 'Elige una flor para quitarla 🌱' : 'Usar la pala 🪏';
    }
    visibleFlowers.forEach((flower, index) => {
        const item = document.createElement('button');
        item.type = 'button';
        const needsWater = flowersToWaterIds.has(flower.id);
        const isSelected = flower.id === selectedGardenFlowerId;
        item.className = 'garden-flower' + (needsWater ? ' needs-water' : '') + (isSelected ? ' is-selected' : '');
        item.style.setProperty('--flower-color', flower.color || '#e783a8');
        item.disabled = gardenBusy;
        const memory = gardenMemoryForFlower(flower);
        const flowerName = 'Flor de recuerdo ' + (memory && memory.title ? memory.title : index + 1);
        item.setAttribute('aria-label', gardenShovelMode ? 'Quitar ' + flowerName : flowerName + (needsWater ? ', necesita agua' : ', selecciona para ver el mensaje'));
        item.setAttribute('aria-pressed', String(isSelected));
        item.title = gardenShovelMode ? 'Retirar esta flor con la pala' : needsWater ? 'Necesita agua hoy; selecciónala para ver su recuerdo' : 'Seleccionar y mostrar el recuerdo que hizo crecer esta flor';
        const bloom = document.createElement('span');
        bloom.className = 'garden-flower-bloom';
        bloom.textContent = ['🌷', '🌼', '🌸', '🌺', '💐'][index % 5];
        const label = document.createElement('span');
        label.className = 'garden-flower-label';
        label.textContent = needsWater ? 'Pide agua 💧' : 'Recuerdo ' + (index + 1);
        item.append(bloom, label);
        item.addEventListener('click', () => {
            if (!gardenShovelMode) {
                selectedGardenFlowerId = flower.id;
                if (gardenMemoryMessage) gardenMemoryMessage.hidden = true;
                setStatus(gardenStatus, needsWater ? 'Esta flor quiere un poquito de agua y guarda un recuerdo suyo 💧' : 'Flor seleccionada. Pulsen «Mostrar mensaje» para leer el recuerdo que la hizo crecer 💌');
                renderGarden();
                return;
            }
            removeGardenFlower(flower);
        });
        gardenPlants.append(item);
    });
}

let gardenResizeTimer = null;
window.addEventListener('resize', () => {
    if (!gardenBed) return;
    clearTimeout(gardenResizeTimer);
    gardenResizeTimer = setTimeout(renderGarden, 120);
});

async function loadGardenFlowers() {
    if (!supabaseReady || !gardenBed) return;
    try {
        const rows = await supabaseRequest('/rest/v1/garden_flowers?select=id,memory_id,color,created_at,removed_at,watered_on&order=created_at.asc&limit=1000');
        gardenFlowers = Array.isArray(rows) ? rows : [];
        sharedMemories.filter(memory => memory.kind === 'diary').forEach(memory => gardenMemoryCache.set(memory.id, memory));
        let messageLoadFailed = false;
        const missingMemoryIds = [...new Set(gardenFlowers.map(flower => flower.memory_id))].filter(id => !gardenMemoryCache.has(id));
        for (let start = 0; start < missingMemoryIds.length; start += 80) {
            const batch = missingMemoryIds.slice(start, start + 80);
            try {
                const memories = await supabaseRequest('/rest/v1/memories?select=id,kind,title,content,created_at&id=in.(' + batch.map(encodeURIComponent).join(',') + ')&kind=eq.diary');
                if (Array.isArray(memories)) memories.forEach(memory => gardenMemoryCache.set(memory.id, memory));
            } catch {
                messageLoadFailed = true;
            }
        }
        setStatus(gardenStatus, messageLoadFailed ? 'Las flores cargaron; algunos mensajes no están disponibles por ahora.' : 'Cada entrada del diario vive aquí como una flor compartida.');
        renderGarden();
    } catch (error) {
        setStatus(gardenStatus, (error.message || 'No se pudo cargar el jardín.') + ' Ejecuta supabase/add-virtual-garden-house.sql y supabase/add-garden-watering.sql en Supabase > SQL Editor.');
    }
}

async function patchGardenFlower(flower, removedAt) {
    gardenBusy = true;
    renderGarden();
    try {
        const rows = await supabaseRequest('/rest/v1/garden_flowers?id=eq.' + encodeURIComponent(flower.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
            body: JSON.stringify({ removed_at: removedAt })
        });
        const updated = Array.isArray(rows) ? rows[0] : null;
        if (!updated) throw new Error('La flor ya cambió desde otro dispositivo. Actualizando el jardín…');
        gardenFlowers = gardenFlowers.map(item => item.id === updated.id ? updated : item);
        gardenShovelMode = false;
        setStatus(gardenStatus, removedAt ? 'La flor quedó guardada en la pala; pueden restaurarla cuando quieran. 🌱' : '¡La flor volvió a su jardín! 🌷');
    } catch (error) {
        setStatus(gardenStatus, error.message || 'No se pudo actualizar la flor.');
        await loadGardenFlowers();
    } finally {
        gardenBusy = false;
        renderGarden();
    }
}

function removeGardenFlower(flower) {
    patchGardenFlower(flower, new Date().toISOString());
}

if (gardenShovelButton) {
    gardenShovelButton.addEventListener('click', () => {
        gardenShovelMode = !gardenShovelMode;
        setStatus(gardenStatus, gardenShovelMode ? 'Ahora toquen la flor que quieren guardar en la pala.' : 'La pala quedó guardada.');
        renderGarden();
    });
}

if (gardenRestoreButton) {
    gardenRestoreButton.addEventListener('click', async () => {
        const flower = gardenFlowers.filter(item => item.removed_at).sort((a, b) => String(b.removed_at).localeCompare(String(a.removed_at)))[0];
        if (flower) await patchGardenFlower(flower, null);
    });
}

if (gardenShowMessageButton) {
    gardenShowMessageButton.addEventListener('click', () => {
        const flower = gardenFlowers.find(item => item.id === selectedGardenFlowerId && !item.removed_at);
        const memory = gardenMemoryForFlower(flower);
        if (!memory) {
            setStatus(gardenStatus, 'No encontramos el mensaje de esta flor. Recarguen el jardín y vuelvan a seleccionarla.');
            return;
        }
        if (gardenMemoryTitle) gardenMemoryTitle.textContent = memory.title || 'Un recuerdo nuestro';
        if (gardenMemoryContent) gardenMemoryContent.textContent = memory.content || 'Este recuerdo no tiene texto.';
        if (gardenMemoryDate) {
            gardenMemoryDate.textContent = memory.created_at ? new Date(memory.created_at).toLocaleString('es') : '';
            gardenMemoryDate.dateTime = memory.created_at || '';
        }
        if (gardenMemoryMessage) gardenMemoryMessage.hidden = false;
    });
}

const gardenMemoryClose = document.getElementById('garden-memory-close');
if (gardenMemoryClose && gardenMemoryMessage) {
    gardenMemoryClose.addEventListener('click', () => { gardenMemoryMessage.hidden = true; });
}

if (gardenWaterButton) {
    gardenWaterButton.addEventListener('click', async () => {
        if (gardenBusy) return;
        const flowers = gardenFlowersToWater();
        if (!flowers.length) return;
        gardenBusy = true;
        renderGarden();
        try {
            const ids = flowers.map(flower => encodeURIComponent(flower.id)).join(',');
            const rows = await supabaseRequest('/rest/v1/garden_flowers?id=in.(' + ids + ')&removed_at=is.null', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
                body: JSON.stringify({ watered_on: petDayKey() })
            });
            if (!Array.isArray(rows) || rows.length === 0) throw new Error('Las flores ya recibieron agua desde otro dispositivo. Actualizando el jardín…');
            const updatedById = new Map(rows.map(flower => [flower.id, flower]));
            gardenFlowers = gardenFlowers.map(flower => updatedById.get(flower.id) || flower);
            setStatus(gardenStatus, rows.length === 1 ? '¡Una flor recibió agua y quedó feliz! 💧🌷' : '¡' + rows.length + ' flores recibieron agua y quedaron felices! 💧🌷');
        } catch (error) {
            setStatus(gardenStatus, error.message || 'No se pudo regar el jardín.');
            await loadGardenFlowers();
        } finally {
            gardenBusy = false;
            renderGarden();
        }
    });
}

// El catálogo se genera de forma determinista: 12 objetos × 16 estilos × 16 colores × 4 materiales.
const houseDecorTypes = [
    ['Sofá', '🛋️'], ['Sillón', '💺'], ['Alfombra', '🧶'], ['Mesa', '🪑'], ['Lámpara', '💡'], ['Planta', '🪴'],
    ['Estantería', '📚'], ['Cuadro', '🖼️'], ['Cortinas', '🪟'], ['Cojines', '🛏️'], ['Jarrón', '🏺'], ['Reloj', '🕰️']
];
const houseDecorStyles = ['romántico', 'campestre', 'japonés', 'minimalista', 'bohemio', 'vintage', 'moderno', 'costero', 'floral', 'nórdico', 'art déco', 'mágico', 'mediterráneo', 'industrial', 'palaciego', 'de ensueño'];
const houseDecorColors = ['rosa pétalo', 'lavanda', 'menta', 'marfil', 'cielo', 'durazno', 'cereza', 'esmeralda', 'azul noche', 'dorado', 'crema', 'coral', 'lila', 'terracota', 'perla', 'chocolate'];
const houseDecorMaterials = [
    { name: 'de lino', luxury: false }, { name: 'de madera tallada', luxury: false },
    { name: 'de terciopelo', luxury: false }, { name: 'de mármol y oro', luxury: true }
];
const houseDecorationCatalog = [];
houseDecorTypes.forEach(([type, icon], typeIndex) => {
    houseDecorStyles.forEach((style, styleIndex) => {
        houseDecorColors.forEach((color, colorIndex) => {
            houseDecorMaterials.forEach((material, materialIndex) => {
                houseDecorationCatalog.push({
                    id: [typeIndex, styleIndex, colorIndex, materialIndex].join('-'),
                    label: type + ' ' + style + ' ' + color + ' ' + houseDecorMaterials[materialIndex].name,
                    icon,
                    luxury: material.luxury || style === 'palaciego'
                });
            });
        });
    });
});

const houseFloorRooms = [
    { floor: 1, title: 'Planta baja', key: 'ground', rooms: [['sala', 'Sala de estar'], ['comedor', 'Comedor'], ['cocina', 'Cocina'], ['jardin', 'Jardín de invierno']] },
    { floor: 2, title: 'Segundo piso', key: 'upper', rooms: [['dormitorio', 'Dormitorio'], ['estudio', 'Estudio'], ['balcon', 'Balcón'], ['lectura', 'Rincón de lectura']] },
    { floor: 3, title: 'Tercer piso', key: 'attic', rooms: [['cine', 'Cine en casa'], ['suite', 'Suite de sueños'], ['taller', 'Taller creativo'], ['observatorio', 'Observatorio']] }
];
const houseRiddles = [
    { question: 'Tiene agujas y no cose; da vueltas y no camina. ¿Qué es?', answers: ['reloj', 'un reloj'] },
    { question: 'Cuanto más seca, más moja. ¿Qué es?', answers: ['toalla', 'una toalla'] },
    { question: 'Tiene hojas y no es árbol; cuenta historias sin hablar. ¿Qué es?', answers: ['libro', 'un libro'] },
    { question: 'Por la mañana camina en cuatro patas, al mediodía en dos y al anochecer en tres. ¿Quién es?', answers: ['el ser humano', 'humano', 'una persona', 'la persona'] },
    { question: 'Si me nombras, desaparezco. ¿Qué soy?', answers: ['silencio', 'el silencio'] },
    { question: 'Tiene ciudades, pero no casas; ríos, pero no agua. ¿Qué es?', answers: ['mapa', 'un mapa'] },
    { question: 'Cuanto más le quitas, más grande se vuelve. ¿Qué es?', answers: ['un agujero', 'agujero'] },
    { question: 'No tiene boca y responde cuando le hablas. ¿Qué es?', answers: ['eco', 'el eco'] },
    { question: 'Sube y baja, pero siempre se queda en el mismo lugar. ¿Qué es?', answers: ['escalera', 'una escalera'] },
    { question: 'Tiene dientes, pero no puede comer. ¿Qué es?', answers: ['peine', 'un peine'] },
    { question: 'Corre sin tener piernas y murmura sin tener voz. ¿Qué es?', answers: ['rio', 'río', 'un rio', 'un río'] },
    { question: 'Siempre está delante de ti, pero no lo puedes ver. ¿Qué es?', answers: ['el futuro', 'futuro'] }
];
let virtualHouse = null;
let houseSaving = false;
const houseSearchText = new Map();
const houseFloorsContainer = document.getElementById('house-floors');
const houseStatus = document.getElementById('house-status');
const houseRiddleText = document.getElementById('house-riddle-text');
const houseRiddleForm = document.getElementById('house-riddle-form');
const houseRiddleStatus = document.getElementById('house-riddle-status');
const houseRiddle = houseRiddles[Math.floor(Date.parse(petDayKey() + 'T12:00:00Z') / 86400000) % houseRiddles.length];

function houseNormalize(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').trim().replace(/\s+/g, ' ');
}

function housePanelHasFocus() {
    const panel = document.getElementById('tab10');
    return Boolean(panel && panel.contains(document.activeElement));
}

function houseRoomItems(floorKey, roomKey) {
    if (!virtualHouse || !virtualHouse.decorations) return [];
    const rooms = virtualHouse.decorations[floorKey] || {};
    return Array.isArray(rooms[roomKey]) ? rooms[roomKey] : [];
}

function houseFloorCount(floorKey) {
    const definition = houseFloorRooms.find(floor => floor.key === floorKey);
    if (!definition) return 0;
    return definition.rooms.reduce((sum, [roomKey]) => sum + houseRoomItems(floorKey, roomKey).length, 0);
}

function houseFloorUnlocked(floorNumber) {
    if (floorNumber === 1) return true;
    if (floorNumber === 2) return houseFloorCount('ground') >= 12;
    return houseFloorCount('ground') >= 12 && houseFloorCount('upper') >= 12;
}

function houseLuxuryUnlocked() {
    const diaryCount = sharedMemories.filter(item => item.kind === 'diary').length;
    const petWeight = sharedPet ? currentPetWeight(sharedPet, petDayKey()) : 0;
    return Boolean(virtualHouse && (virtualHouse.riddle_solved || virtualHouse.luxury_unlocked)) || diaryCount >= 3 || petWeight >= 10;
}

function renderHouseSearchResults(floorKey, roomKey, resultBox, queryText, luxuryUnlocked) {
    const query = houseNormalize(queryText);
    const selected = houseRoomItems(floorKey, roomKey);
    const matches = houseDecorationCatalog.filter(item => {
        if (selected.includes(item.id)) return false;
        return !query || houseNormalize(item.label).includes(query);
    }).slice(0, query ? 18 : 10);
    resultBox.replaceChildren();
    if (!matches.length) {
        const empty = document.createElement('p');
        empty.className = 'house-search-empty';
        empty.textContent = 'No encontramos decoraciones con ese nombre.';
        resultBox.append(empty);
        return;
    }
    matches.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'house-decoration-choice' + (item.luxury ? ' is-luxury' : '');
        button.disabled = houseSaving || (item.luxury && !luxuryUnlocked);
        button.title = item.luxury && !luxuryUnlocked ? 'Desbloqueen el lujo con una meta compartida' : 'Colocar esta decoración';
        const icon = document.createElement('span');
        icon.className = 'house-decoration-icon';
        icon.textContent = item.luxury && !luxuryUnlocked ? '🔒' : item.icon;
        const label = document.createElement('span');
        label.className = 'house-decoration-label';
        label.textContent = item.label;
        const badge = document.createElement('span');
        badge.className = 'house-decoration-badge';
        badge.textContent = item.luxury ? (luxuryUnlocked ? 'Lujo ✨' : 'Lujo bloqueado') : 'Añadir +';
        button.append(icon, label, badge);
        button.addEventListener('click', () => addHouseDecoration(floorKey, roomKey, item.id));
        resultBox.append(button);
    });
}

function renderVirtualHouse() {
    if (!houseFloorsContainer || !virtualHouse) return;
    houseFloorsContainer.replaceChildren();
    const luxuryUnlocked = houseLuxuryUnlocked();
    const diaryCount = sharedMemories.filter(item => item.kind === 'diary').length;
    const petWeight = sharedPet ? currentPetWeight(sharedPet, petDayKey()) : 0;
    const luxuryStatus = document.getElementById('house-luxury-progress');
    const floorStatus = document.getElementById('house-floor-progress');
    if (luxuryStatus) {
        const reason = virtualHouse.riddle_solved ? 'acertijo resuelto' : virtualHouse.luxury_unlocked ? 'meta compartida alcanzada' : diaryCount >= 3 ? diaryCount + ' recuerdos del diario' : petWeight >= 10 ? petWeight.toFixed(1) + ' kg de cariño' : 'acertijo, tres recuerdos del diario o 10 kg';
        luxuryStatus.textContent = luxuryUnlocked ? 'Decoración de lujo desbloqueada por ' + reason + ' ✨' : 'Lujo bloqueado · meta actual: ' + diaryCount + '/3 recuerdos · ' + petWeight.toFixed(1) + '/10 kg · acertijo de hoy';
    }
    if (floorStatus) {
        floorStatus.textContent = 'Planta baja: ' + houseFloorCount('ground') + ' decoraciones · segundo piso: ' + (houseFloorUnlocked(2) ? houseFloorCount('upper') + ' decoraciones' : 'se abre con 12 decoraciones abajo') + ' · tercer piso: ' + (houseFloorUnlocked(3) ? houseFloorCount('attic') + ' decoraciones' : 'se abre decorando 12 objetos en cada piso anterior');
    }
    houseFloorRooms.forEach(floor => {
        const section = document.createElement('section');
        section.className = 'house-floor';
        section.dataset.floor = String(floor.floor);
        const heading = document.createElement('div');
        heading.className = 'house-floor-heading';
        const title = document.createElement('h3');
        title.textContent = floor.title;
        const count = document.createElement('span');
        count.className = 'house-floor-count';
        count.textContent = houseFloorCount(floor.key) + ' objetos';
        heading.append(title, count);
        section.append(heading);
        if (!houseFloorUnlocked(floor.floor)) {
            const locked = document.createElement('div');
            locked.className = 'house-floor-locked';
            locked.textContent = floor.floor === 2
                ? 'El segundo piso se desbloquea al colocar 12 decoraciones en la planta baja. 🪜'
                : 'El tercer piso se desbloquea al colocar 12 decoraciones en cada uno de los dos primeros pisos. 🪜';
            section.append(locked);
            houseFloorsContainer.append(section);
            return;
        }
        const roomsGrid = document.createElement('div');
        roomsGrid.className = 'house-rooms-grid';
        floor.rooms.forEach(([roomKey, roomName]) => {
            const room = document.createElement('article');
            room.className = 'house-room';
            const roomHeading = document.createElement('div');
            roomHeading.className = 'house-room-heading';
            const roomTitle = document.createElement('h4');
            roomTitle.textContent = roomName;
            const roomCount = document.createElement('span');
            roomCount.className = 'house-room-count';
            roomCount.textContent = houseRoomItems(floor.key, roomKey).length + ' colocadas';
            roomHeading.append(roomTitle, roomCount);
            const scene = document.createElement('div');
            scene.className = 'house-room-scene';
            scene.setAttribute('aria-label', 'Vista de ' + roomName);
            const sceneEmpty = document.createElement('span');
            sceneEmpty.className = 'house-room-empty';
            sceneEmpty.textContent = 'Lista para sus ideas ♡';
            const sceneItems = document.createElement('div');
            sceneItems.className = 'house-room-scene-items';
            const selectedDecorations = houseRoomItems(floor.key, roomKey);
            const visibleSceneItems = selectedDecorations.slice(-8);
            visibleSceneItems.forEach((id, index) => {
                const decor = houseDecorationCatalog.find(item => item.id === id);
                if (!decor) return;
                const object = document.createElement('span');
                object.className = 'house-scene-object';
                object.textContent = decor.icon;
                object.title = decor.label;
                object.style.gridColumn = String((index % 4) + 1);
                object.style.gridRow = String(Math.floor((index % 8) / 4) + 1);
                sceneItems.append(object);
            });
            sceneEmpty.hidden = selectedDecorations.length > 0;
            scene.append(sceneEmpty, sceneItems);
            const placed = document.createElement('div');
            placed.className = 'house-placed-decorations';
            placed.setAttribute('aria-label', 'Decoraciones colocadas en ' + roomName + ', selecciona una para quitarla');
            selectedDecorations.forEach(id => {
                const decor = houseDecorationCatalog.find(item => item.id === id);
                if (!decor) return;
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'house-placed-item';
                chip.disabled = houseSaving;
                chip.title = 'Quitar esta decoración';
                chip.textContent = decor.icon + ' ' + decor.label + ' ×';
                chip.addEventListener('click', () => removeHouseDecoration(floor.key, roomKey, id));
                placed.append(chip);
            });
            const searchLabel = document.createElement('label');
            searchLabel.className = 'house-search-label';
            searchLabel.textContent = 'Buscar decoraciones en ' + roomName;
            const search = document.createElement('input');
            search.type = 'search';
            search.className = 'house-search';
            search.placeholder = 'Sofá rosa, lámpara vintage, madera…';
            search.autocomplete = 'off';
            search.value = houseSearchText.get(floor.key + ':' + roomKey) || '';
            search.setAttribute('aria-label', searchLabel.textContent);
            const results = document.createElement('div');
            results.className = 'house-decoration-results';
            search.addEventListener('input', () => {
                houseSearchText.set(floor.key + ':' + roomKey, search.value);
                renderHouseSearchResults(floor.key, roomKey, results, search.value, luxuryUnlocked);
            });
            room.append(roomHeading, scene, placed, searchLabel, search, results);
            renderHouseSearchResults(floor.key, roomKey, results, search.value, luxuryUnlocked);
            roomsGrid.append(room);
        });
        section.append(roomsGrid);
        houseFloorsContainer.append(section);
    });
}

async function saveVirtualHouse(nextHouse, successMessage) {
    if (!supabaseReady || houseSaving || !virtualHouse) return;
    houseSaving = true;
    renderVirtualHouse();
    try {
        await supabaseRequest('/rest/v1/virtual_house?id=eq.1', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
            body: JSON.stringify(nextHouse)
        });
        virtualHouse = Object.assign({}, virtualHouse, nextHouse);
        setStatus(houseStatus, successMessage);
    } catch (error) {
        setStatus(houseStatus, (error.message || 'No se pudo guardar la casa.') + ' Ejecuta supabase/add-virtual-garden-house.sql.');
    } finally {
        houseSaving = false;
        renderVirtualHouse();
    }
}

async function addHouseDecoration(floorKey, roomKey, decorationId) {
    if (!virtualHouse || houseSaving) return;
    const decorations = JSON.parse(JSON.stringify(virtualHouse.decorations || {}));
    if (!decorations[floorKey]) decorations[floorKey] = {};
    if (!Array.isArray(decorations[floorKey][roomKey])) decorations[floorKey][roomKey] = [];
    if (!decorations[floorKey][roomKey].includes(decorationId)) decorations[floorKey][roomKey].push(decorationId);
    await saveVirtualHouse({ decorations }, '¡Qué bonito! La decoración quedó guardada en su casa compartida 🏡');
}

async function removeHouseDecoration(floorKey, roomKey, decorationId) {
    if (!virtualHouse || houseSaving) return;
    const decorations = JSON.parse(JSON.stringify(virtualHouse.decorations || {}));
    decorations[floorKey] = decorations[floorKey] || {};
    decorations[floorKey][roomKey] = (decorations[floorKey][roomKey] || []).filter(id => id !== decorationId);
    await saveVirtualHouse({ decorations }, 'La decoración volvió al catálogo.');
}

function normalizeRiddleAnswer(value) {
    return houseNormalize(value).replace(/[¿?¡!.,;:]/g, '');
}

if (houseRiddleText) houseRiddleText.textContent = houseRiddle.question;
if (houseRiddleForm) {
    houseRiddleForm.addEventListener('submit', async event => {
        event.preventDefault();
        const input = document.getElementById('house-riddle-answer');
        const answer = normalizeRiddleAnswer(input && input.value);
        if (!virtualHouse || houseSaving) return;
        if (virtualHouse.riddle_solved) {
            setStatus(houseRiddleStatus, 'El acertijo ya quedó resuelto para ustedes. ¡El lujo está desbloqueado! ✨');
            return;
        }
        const accepted = houseRiddle.answers.map(normalizeRiddleAnswer);
        if (!accepted.includes(answer)) {
            setStatus(houseRiddleStatus, 'Todavía no es esa respuesta. ¡Pueden volver a intentarlo! 🧩');
            return;
        }
        input.value = '';
        await saveVirtualHouse({ riddle_solved: true }, '¡Lo resolvieron! Toda la casa ahora puede usar decoración de lujo ✨');
        setStatus(houseRiddleStatus, '¡Correcto! El lujo ya está disponible en todas las habitaciones 🤍');
    });
}


async function checkHouseMilestones() {
    if (!virtualHouse || virtualHouse.luxury_unlocked || virtualHouse.riddle_solved) return;
    const diaryCount = sharedMemories.filter(item => item.kind === 'diary').length;
    const petWeight = sharedPet ? currentPetWeight(sharedPet, petDayKey()) : 0;
    if (diaryCount >= 3 || petWeight >= 10) {
        await saveVirtualHouse({ luxury_unlocked: true }, '¡Meta alcanzada! La decoración de lujo ya quedó desbloqueada para siempre ✨');
    }
}

async function loadVirtualHouse() {
    if (!supabaseReady || !houseFloorsContainer) return;
    try {
        const rows = await supabaseRequest('/rest/v1/virtual_house?select=id,decorations,riddle_solved,luxury_unlocked&id=eq.1&limit=1');
        virtualHouse = Array.isArray(rows) ? rows[0] || null : null;
        if (!virtualHouse) throw new Error('No se encontró la casa virtual.');
        if (houseRiddleStatus && virtualHouse.riddle_solved) setStatus(houseRiddleStatus, 'El acertijo ya está resuelto; la decoración de lujo permanece disponible ✨');
        setStatus(houseStatus, 'Sus habitaciones y decoraciones se comparten entre todos los visitantes.');
        if (!housePanelHasFocus()) renderVirtualHouse();
        checkHouseMilestones();
    } catch (error) {
        setStatus(houseStatus, (error.message || 'No se pudo cargar la casa virtual.') + ' Ejecuta supabase/add-virtual-garden-house.sql en Supabase > SQL Editor.');
    }
}

async function initializeVirtualFeatures() {
    syncSiteSoundButton();
    syncGardenMusicButton();
    document.querySelectorAll('.tab-btn').forEach(button => {
        button.addEventListener('click', () => {
            if (button.getAttribute('aria-controls') !== 'tab9' && gardenMusicEnabled) stopGardenMusic();
        });
    });
    if (!supabaseReady) {
        setStatus(gardenStatus, 'Conecta Supabase para compartir el jardín y la casa virtual.');
        setStatus(houseStatus, 'Conecta Supabase para guardar las flores y decoraciones entre dispositivos.');
        setStatus(houseRiddleStatus, 'El acertijo estará disponible al conectar Supabase.');
        return;
    }
    await Promise.all([loadGardenFlowers(), loadVirtualHouse()]);
}

function setPetExpression(expression) {
    const figure = document.getElementById('pet-figure');
    if (!figure) return;
    const allowed = ['happy', 'love', 'curious', 'sleepy', 'sad', 'crying', 'excited', 'chubby', 'thin'];
    const safeExpression = allowed.includes(expression) ? expression : 'happy';
    figure.dataset.expression = safeExpression;
    if (petExpressionBubble) {
        const face = { happy: '😊', love: '🥰', curious: '🤔', sleepy: '😴', sad: '🥺', crying: '😭', excited: '🤩', chubby: '😳', thin: '🥺' };
        petExpressionBubble.textContent = face[safeExpression];
        petExpressionBubble.setAttribute('aria-label', 'Expresión: ' + safeExpression);
    }
}

function updatePetExpression(weight = sharedPet ? currentPetWeight(sharedPet, petDayKey()) : 4) {
    if (!sharedPet) return;
    const hungryDays = daysBetweenPetDates(sharedPet.last_fed_on, petDayKey());
    if (weight > 20) {
        setPetExpression('chubby');
        return;
    }
    if (weight < 3) {
        setPetExpression('thin');
        return;
    }
    if (hungryDays >= 2) {
        setPetExpression(Math.random() < .35 ? 'crying' : 'sad');
        return;
    }
    const choices = ['happy', 'love', 'curious', 'sleepy', 'excited'];
    setPetExpression(choices[Math.floor(Math.random() * choices.length)]);
}


initializeGallery();
initializePet();
initializeVirtualFeatures();
setInterval(() => {
    if (sharedPet) updatePetExpression();
}, 15000);
if (supabaseReady) {
    setInterval(() => {
        if (!editingGalleryId) loadGalleryItems().catch(() => {});
        loadPetState().catch(() => {});
        loadPetAnswerHistory();
        loadGardenFlowers();
        loadVirtualHouse();
    }, 30000);
    setInterval(renderPet, 60000);
}
