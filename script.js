"use strict";

// --- NAVEGACIÓN ENTRE PESTAÑAS ---
function openTab(event, tabId) {
    const previousTab = document.querySelector('.tab-btn.active')?.getAttribute('aria-controls');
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
        if (previousTab !== tabId) document.dispatchEvent(new Event('shared-tab-change'));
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
const reunionForm = document.getElementById('reunion-form');
const reunionStatus = document.getElementById('reunion-status');
const reunionEndpoint = '/rest/v1/virtual_house?id=eq.1&select=reunion_at';
const cachedReunion = getStoredValue(reunionDateStorageKey);
let reunionTarget = cachedReunion ? new Date(cachedReunion.length === 10 ? cachedReunion + 'T00:00' : cachedReunion) : null;
if (reunionTarget && !Number.isFinite(reunionTarget.getTime())) reunionTarget = null;
let editingReunion = false;
let reunionRevision = 0;
function showReunionDate() {
    if (!reunionTarget || editingReunion) return;
    const local = new Date(reunionTarget.getTime() - reunionTarget.getTimezoneOffset() * 60000);
    reunionDateInput.value = local.toISOString().split('.')[0].slice(0, -3);
}
async function loadReunionDate() {
    const revision = reunionRevision;
    const rows = await supabaseRequest(reunionEndpoint);
    if (revision !== reunionRevision || editingReunion || !rows?.[0]?.reunion_at) return;
    reunionTarget = new Date(rows[0].reunion_at);
    setStoredValue(reunionDateStorageKey, reunionTarget.toISOString());
    showReunionDate();
    updateReunionTimer();
}
reunionDateInput.addEventListener('input', () => { editingReunion = true; });
reunionForm.addEventListener('submit', async event => {
    event.preventDefault();
    const next = new Date(reunionDateInput.value);
    if (!Number.isFinite(next.getTime())) return;
    const iso = next.toISOString();
    ++reunionRevision;
    editingReunion = true;
    const button = reunionForm.querySelector('button');
    button.disabled = true;
    reunionDateInput.disabled = true;
    try {
        if (supabaseReady) {
            const rows = await supabaseRequest(reunionEndpoint, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
                body: JSON.stringify({ reunion_at: iso })
            });
            if (!rows?.[0]?.reunion_at) throw new Error();
        }
        reunionTarget = next;
        setStoredValue(reunionDateStorageKey, iso);
        editingReunion = false;
        reunionStatus.textContent = supabaseReady ? 'Fecha guardada para los dos 🤍' : 'Fecha guardada en este dispositivo.';
        updateReunionTimer();
    } catch {
        reunionStatus.textContent = 'No se pudo guardar la fecha. Vuelve a intentarlo.';
    } finally {
        ++reunionRevision;
        button.disabled = false;
        reunionDateInput.disabled = false;
    }
});
function updateReunionTimer() {
    const now = new Date();
    let difference = reunionTarget ? Math.max(0, reunionTarget - now) : 0;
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
        message.textContent = !reunionTarget ? 'Elijan la fecha de su reencuentro 🤍' : reunionTarget <= now
            ? '¡Llegó el día de volver a vernos! 🤍'
            : 'Ya falta un poquito menos 🤍';
    }
}

showReunionDate();
updateReunionTimer();

// --- CONEXIÓN CON SUPABASE ---
const appConfig = window.APP_CONFIG || {};
const supabaseUrl = String(appConfig.supabaseUrl || '').trim().replace(/\/+$/, '');
const supabasePublishableKey = String(appConfig.supabasePublishableKey || '').trim();
const supabaseReady = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)
    && supabasePublishableKey.startsWith('sb_publishable_');
const memoriesEndpoint = supabaseUrl + '/rest/v1/memories';
const storageBucket = 'shared-memories';
let sharedMemories = [];
let memoriesLoaded = false;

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

const mediaOrigin = window.location.hostname.endsWith('.vercel.app') ? window.location.origin : 'https://fer-x-ana.vercel.app';

function publicStorageUrl(bucket, path) {
    const encodedPath = String(path).split('/').map(encodeURIComponent).join('/');
    const mediaKind = bucket === storageBucket ? 'photos' : 'gallery';
    return mediaOrigin + '/media/' + mediaKind + '/' + encodedPath;
}

function publicPhotoUrl(path) {
    // Solo se muestran fotos subidas con el formato que usa esta página.
    if (!/^(?:songs|dedications)\/[0-9a-f-]{36}\.jpg$/i.test(String(path || ''))) return '';
    return publicStorageUrl(storageBucket, path);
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
            let quality = 0.78;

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
                    if (blob.size <= 240 * 1024) {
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
            'Cache-Control': 'max-age=86400',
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

function keepUnchangedRows(previous, incoming) {
    const byId = new Map(previous.map(row => [row.id, row]));
    return incoming.map(row => {
        const oldRow = byId.get(row.id);
        return oldRow && JSON.stringify(oldRow) === JSON.stringify(row) ? oldRow : row;
    });
}

// Mantener un reproductor en su nodo conserva la reproducción al llegar otra publicación.
const mediaCardState = new WeakMap();
function syncMediaCards(container, rows, editingId, makeCard) {
    const ids = new Set(rows.map(row => row.id));
    const existing = new Map();
    for (const card of Array.from(container.children)) {
        const state = mediaCardState.get(card);
        if (state && ids.has(state.row.id)) existing.set(state.row.id, card);
        else card.remove();
    }
    let cursor = container.firstElementChild;
    for (const row of rows) {
        let card = existing.get(row.id);
        const state = card && mediaCardState.get(card);
        const editing = row.id === editingId;
        if (!state || state.row !== row || state.editing !== editing) {
            const next = makeCard(row);
            mediaCardState.set(next, { row, editing });
            if (card) {
                card.replaceWith(next);
                if (cursor === card) cursor = next;
            }
            card = next;
        }
        if (card !== cursor) container.insertBefore(card, cursor);
        cursor = card.nextElementSibling;
    }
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
    // El editor conserva los cambios sin enviar, incluso si una lectura ya estaba en curso.
    if (editingMemoryId) return;
    const incoming = Array.isArray(rows) ? rows.map(memory => Object.assign({ reactions: {} }, memory)) : [];
    if (memoriesLoaded && JSON.stringify(incoming) === JSON.stringify(sharedMemories)) return;
    memoriesLoaded = true;
    sharedMemories = keepUnchangedRows(sharedMemories, incoming);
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
    musicEmpty.hidden = songs.length > 0;

    syncMediaCards(musicList, songs, editingMemoryId, song => {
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
        return card;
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
        body.className = 'diary-bubble';
        body.textContent = entry.content || '';
        card.append(heading, body);
        renderDiaryReactions(entry, card);
        renderMemoryActions(entry, card);
        diaryList.append(card);
    });
}

const diaryStyles = document.getElementById('diary-styles');
const diaryStyleStatus = document.getElementById('diary-style-status');
const diaryStyleUrl = '/rest/v1/virtual_house?id=eq.1&select=diary_style';
let savedDiaryStyle = Number(getStoredValue('ferxanaDiaryStyle')) || 1;
let diaryStyleVersion = 0;
let savingDiaryStyle = false;

function showDiaryStyle(style) {
    const input = diaryStyles.querySelector('input[value="' + style + '"]');
    if (!input) return;
    input.checked = true;
    diaryList.dataset.paper = String(style);
}

function rememberDiaryStyle(rows) {
    const value = rows?.[0]?.diary_style;
    if (!Number.isInteger(value) || !diaryStyles.querySelector('input[value="' + value + '"]')) throw new Error();
    savedDiaryStyle = value;
    showDiaryStyle(value);
    setStoredValue('ferxanaDiaryStyle', String(value));
}

async function loadDiaryStyle() {
    if (savingDiaryStyle) return;
    const version = ++diaryStyleVersion;
    try {
        const rows = await supabaseRequest(diaryStyleUrl);
        if (version !== diaryStyleVersion) return;
        rememberDiaryStyle(rows);
        setStatus(diaryStyleStatus, '');
    } catch {
        if (version === diaryStyleVersion) setStatus(diaryStyleStatus, 'No se pudo consultar el estilo compartido.');
    }
}

showDiaryStyle(savedDiaryStyle);
diaryStyles.addEventListener('change', async event => {
    const next = Number(event.target.value);
    if (savingDiaryStyle || next === savedDiaryStyle) return;
    ++diaryStyleVersion;
    savingDiaryStyle = true;
    diaryStyles.disabled = true;
    showDiaryStyle(next);
    setStatus(diaryStyleStatus, 'Guardando…');
    try {
        const rows = await supabaseRequest(diaryStyleUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
            body: JSON.stringify({ diary_style: next })
        });
        rememberDiaryStyle(rows);
        setStatus(diaryStyleStatus, 'Estilo guardado para los dos.');
    } catch {
        showDiaryStyle(savedDiaryStyle);
        setStatus(diaryStyleStatus, 'No se pudo confirmar el cambio. Vuelve a intentarlo.');
    } finally {
        savingDiaryStyle = false;
        diaryStyles.disabled = false;
    }
});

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
let galleryLoaded = false;
let galleryPreviewUrl = '';
let editingGalleryId = null;

const galleryPathPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|mp4|webm|mov)$/i;

function publicGalleryUrl(path) {
    if (!galleryPathPattern.test(String(path || ''))) return '';
    return publicStorageUrl(galleryBucket, path);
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
        headers: {
            'Content-Type': contentType,
            'Cache-Control': 'max-age=86400',
            'x-upsert': 'false'
        },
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
    if (editingGalleryId) return;
    const incoming = Array.isArray(rows) ? rows : [];
    if (galleryLoaded && JSON.stringify(incoming) === JSON.stringify(galleryItems)) return;
    galleryLoaded = true;
    galleryItems = keepUnchangedRows(galleryItems, incoming);
    renderGallery();
}

function renderGalleryMedia(item, className) {
    const url = publicGalleryUrl(item.media_path);
    if (!url) return null;
    if (item.media_type === 'video') {
        // Evita solicitar los metadatos de todos los videos al abrir la galería.
        const loadButton = document.createElement('button');
        loadButton.type = 'button';
        loadButton.className = className + ' gallery-video-load';
        loadButton.setAttribute('aria-label', 'Cargar y reproducir video: ' + (item.title || 'recuerdo'));

        const icon = document.createElement('span');
        icon.className = 'gallery-video-load-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '▶';
        const label = document.createElement('span');
        label.className = 'gallery-video-load-label';
        label.textContent = 'Toca para cargar y reproducir';
        loadButton.append(icon, label);

        loadButton.addEventListener('click', () => {
            const video = document.createElement('video');
            video.className = className;
            video.controls = true;
            video.preload = 'metadata';
            video.playsInline = true;
            video.setAttribute('aria-label', 'Video: ' + (item.title || 'recuerdo'));
            video.addEventListener('error', () => {
                const notice = document.createElement('p');
                notice.className = 'form-status';
                notice.textContent = 'El video no está disponible ahora. Las descargas pueden pausarse para cuidar la cuota gratuita.';
                video.replaceWith(notice);
            }, { once: true });
            video.src = url;
            loadButton.replaceWith(video);
            video.play().catch(() => {});
        }, { once: true });

        return loadButton;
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
    galleryEmpty.hidden = galleryItems.length > 0;

    syncMediaCards(galleryList, galleryItems, editingGalleryId, item => {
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
        return card;
    });
    if (virtualHouse && houseOpenRooms.has('ground:recuerdos') && !housePanelHasFocus()) renderVirtualHouse();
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

const strokeButton = document.getElementById('pet-stroke');
const petHappinessMeter = document.getElementById('pet-happiness');
const petHappinessValue = document.getElementById('pet-happiness-value');
let showingLoveUntil = 0;
let strokeBusy = false;
let strokeAvailableAt = 0;
let lastKnownStroke = 0;
let strokeTimer;
const strokeLabel = document.getElementById('pet-stroke-label');

function renderStrokeButton() {
    clearTimeout(strokeTimer);
    const seconds = Math.max(0, Math.ceil((strokeAvailableAt - Date.now()) / 1000));
    strokeButton.disabled = !petControlsEnabled || !Number.isInteger(sharedPet?.happiness) || strokeBusy || seconds > 0;
    strokeLabel.textContent = seconds ? 'Acariciarlo en ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : 'Acariciarlo';
    if (seconds) strokeTimer = setTimeout(renderStrokeButton, 1000);
}

function currentPetHappiness() {
    const base = sharedPet?.happiness;
    const anchor = Date.parse(sharedPet?.happiness_as_of);
    if (!Number.isInteger(base) || !Number.isFinite(anchor)) return base;
    const lost = 10 * Math.max(0, Math.floor((Date.now() - anchor) / 3600000));
    return Math.max(0, base - lost);
}

function mergePetHappiness(previous, next) {
    if (Date.parse(previous?.happiness_as_of) > Date.parse(next.happiness_as_of)) {
        next.happiness = previous.happiness;
        next.happiness_as_of = previous.happiness_as_of;
    }
}

function renderHappiness() {
    const value = currentPetHappiness();
    if (!Number.isInteger(value)) return;
    petHappinessMeter.value = value;
    petHappinessValue.textContent = value + ' %';
}

strokeButton.addEventListener('click', async () => {
    if (strokeButton.disabled || strokeBusy) return;
    const audio = siteSoundEnabled && !window.navidad2026?.active() ? getAudioContext() : null;
    strokeBusy = true;
    renderStrokeButton();
    try {
        const result = await supabaseRequest('/rest/v1/rpc/pet_stroke_status', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
        });
        if (!Number.isInteger(result?.happiness) || !Number.isFinite(result.wait_seconds)) throw new Error();
        lastKnownStroke = Date.parse(result.last_stroked_at);
        strokeAvailableAt = Date.now() + result.wait_seconds * 1000;
        mergePetHappiness(sharedPet, result);
        sharedPet.happiness = result.happiness;
        sharedPet.happiness_as_of = result.happiness_as_of;
        renderHappiness();
        updatePetExpression();
        if (!result.accepted) {
            setStatus(petStatus, 'Ya recibió una caricia. El botón indica cuánto falta para la siguiente.');
            return;
        }
        if (audio && siteSoundEnabled) playTinyChime([392, 494, 587], .21);
        showingLoveUntil = Date.now() + 5000;
        setPetExpression('love');
        setTimeout(updatePetExpression, 5000);
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            const heart = strokeButton.querySelector('span');
            heart.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.65) rotate(-12deg)' }, { transform: 'scale(1)' }], 380);
        }
        setStatus(petStatus, (sharedPet.name || 'Nube') + ' se acurruca en tu mano ♡');
    } catch {
        setStatus(petStatus, 'No se pudo confirmar la caricia. Inténtalo de nuevo.');
    } finally {
        strokeBusy = false;
        renderStrokeButton();
    }
});

function setPetScene(figure, scene) {
    figure.dataset.scene = scene;
    const landscape = figure.querySelector('.pet-snow-landscape');
    if (scene !== 'snow-village') {
        landscape?.remove();
    } else if (!landscape) {
        figure.insertAdjacentHTML('beforeend', `<svg class="pet-snow-landscape" viewBox="0 0 280 280" aria-hidden="true" focusable="false">
            <use href="navidad.svg#snow-village" width="280" height="280"/>
        </svg>`);
    }
}

function renderPet() {
    if (!sharedPet) return;
    const today = petDayKey();
    const name = String(sharedPet.name || 'Nube');
    const outfit = petOutfits.has(sharedPet.outfit) ? sharedPet.outfit : 'none';
    const accessory = petAccessories.has(sharedPet.accessory) ? sharedPet.accessory : 'none';
    const scene = petScenes.has(sharedPet.scene) ? sharedPet.scene : 'garden';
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
        setPetScene(figure, scene);
        figure.dataset.accessory = accessory;
    }
    if (nameDisplay) nameDisplay.textContent = name;
    if (nameInput && document.activeElement !== nameInput) nameInput.value = name;
    if (weightDisplay) weightDisplay.textContent = weight.toFixed(1) + ' kg';
    if (foodDisplay) foodDisplay.textContent = foodCount + (foodCount === 1 ? ' porción' : ' porciones');
    renderHappiness();
    renderStrokeButton();
    updatePetSpeech(weight);
    updatePetExpression();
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
            mood.textContent = 'Está descansando. Cuando tengan porciones puede comer otra vez 🤍';
        } else {
            mood.textContent = 'Está esperando que contesten juntitos ✨';
        }
    }
    renderPetChoices();
    renderPetAccessoryInventory();
}

async function loadPetState() {
    let rows;
    try {
        rows = await supabaseRequest(
            '/rest/v1/shared_pet?select=id,name,weight_kg,food_count,last_fed_on,last_exercised_on,weight_updated_on,last_answered_on,last_answer,outfit,scene,accessory,happiness,happiness_as_of,last_stroked_at&id=eq.1&limit=1'
        );
    } catch (error) {
        const message = String(error.message || '').toLowerCase();
        if (!message.includes('accessory') && error.code !== '42703' && error.code !== 'PGRST204') throw error;
        rows = await supabaseRequest(
            '/rest/v1/shared_pet?select=id,name,weight_kg,food_count,last_fed_on,last_exercised_on,weight_updated_on,last_answered_on,last_answer,outfit,scene&id=eq.1&limit=1'
        );
    }
    const previousPet = sharedPet;
    sharedPet = Array.isArray(rows) ? rows[0] || null : null;
    if (sharedPet) mergePetHappiness(previousPet, sharedPet);
    const stamp = Date.parse(sharedPet?.last_stroked_at);
    if (stamp > lastKnownStroke) {
        lastKnownStroke = stamp;
        strokeAvailableAt = stamp + 120000;
    }
    if (sharedPet && !sharedPet.accessory) sharedPet.accessory = 'none';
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

const petPickers = [
    { field: 'outfit', key: 'petOutfit', selector: '[data-pet-outfit]', container: document.querySelector('.pet-outfits'), fallback: 'none', message: 'Su ropita quedó guardada para los dos 🎀' },
    { field: 'scene', key: 'petScene', selector: '[data-pet-scene]', container: document.querySelector('.pet-scenes'), fallback: 'garden', message: '¡Nuevo escenario guardado para los dos! ✨' }
];

function renderPetChoices() {
    for (const picker of petPickers) {
        const buttons = new Map(Array.from(picker.container.querySelectorAll(picker.selector), button => [button.dataset[picker.key], button]));
        for (const product of storeProducts) {
            if (product.category !== picker.field) continue;
            const value = product.id.split(':')[1];
            if (!storeOwns(product.id)) {
                buttons.get(value)?.remove();
                continue;
            }
            if (buttons.has(value)) continue;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pet-' + picker.field + '-btn';
            button.dataset[picker.key] = value;
            button.textContent = product.title + ' ' + product.icon;
            picker.container.append(button);
        }
        for (const button of picker.container.querySelectorAll(picker.selector)) {
            button.disabled = !petControlsEnabled || !!picker.saving;
            button.setAttribute('aria-pressed', String(button.dataset[picker.key] === (sharedPet?.[picker.field] || picker.fallback)));
        }
    }
}

for (const picker of petPickers) {
    picker.container.addEventListener('click', async event => {
        const button = event.target.closest(picker.selector);
        if (!button || button.disabled || !sharedPet || !petControlsEnabled || picker.saving) return;
        const value = button.dataset[picker.key];
        if (sharedPet[picker.field] === value) return;
        picker.saving = true;
        renderPetChoices();
        try {
            await savePetChanges({ [picker.field]: value }, picker.message);
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo guardar la selección.');
        } finally {
            picker.saving = false;
            renderPetChoices();
        }
    });
}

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
        await loadPetState().catch(() => {});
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
    renderStrokeButton();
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
    if (window.navidad2026?.active()) {
        if (button.id !== 'site-sound-toggle') window.navidad2026.playButton(getAudioContext());
        return;
    }
    if (button.classList.contains('store-purchase-button') || button.id === 'pet-stroke') {
        return;

    } else if (button.id === 'pet-feed') {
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
    const label = window.navidad2026?.active() ? 'Sonidos navideños' : 'Sonidos ASMR';
    button.textContent = label + (siteSoundEnabled ? ': activados 🔊' : ': apagados 🔇');
}

document.addEventListener('fin-navidad', syncSiteSoundButton);
const siteSoundToggle = document.getElementById('site-sound-toggle');
if (siteSoundToggle) {
    syncSiteSoundButton();
    siteSoundToggle.addEventListener('click', () => {
        siteSoundEnabled = !siteSoundEnabled;
        setStoredValue('ferxanaSoundsEnabled', String(siteSoundEnabled));
        syncSiteSoundButton();
        if (!siteSoundEnabled) window.navidad2026?.silence();
        else if (window.navidad2026?.active()) window.navidad2026.playButton(getAudioContext());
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
let gardenWaterMode = false;
let gardenBusy = false;
let gardenWateringFlowerId = null;
let selectedGardenFlowerId = null;
let gardenWaterClockTimer = null;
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

function createGardenFlowerArtwork(color, variety) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 120');
    svg.setAttribute('class', 'garden-flower-art');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const bloomColor = color || '#e783a8';
    const lightColor = houseMixColor(bloomColor, '#fff7f5', .42);
    const deepColor = houseMixColor(bloomColor, '#743f65', .25);
    const add = (tag, attrs) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
        svg.append(node);
        return node;
    };
    add('path', { d: 'M50 55 C48 72 54 91 49 111', fill: 'none', stroke: '#4f9860', 'stroke-width': 5, 'stroke-linecap': 'round' });
    add('path', { d: 'M49 87 C31 68 19 76 24 87 C31 95 43 93 50 94 Z', fill: '#88c477', stroke: '#4c965e', 'stroke-width': 1.8 });
    add('path', { d: 'M51 99 C69 79 81 87 76 98 C69 105 58 103 50 105 Z', fill: '#9ad17b', stroke: '#4c965e', 'stroke-width': 1.8 });
    if (variety % 5 === 0) {
        for (let petal = 0; petal < 8; petal += 1) {
            add('ellipse', { cx: 50, cy: 28, rx: 7.5, ry: 14, fill: petal % 2 ? lightColor : bloomColor, stroke: deepColor, 'stroke-width': 1.3, transform: 'rotate(' + (petal * 45) + ' 50 42)' });
        }
        add('circle', { cx: 50, cy: 42, r: 8, fill: '#f4ce69', stroke: '#bd8944', 'stroke-width': 1.4 });
        add('circle', { cx: 47, cy: 40, r: 1.6, fill: '#fff8da' });
    } else if (variety % 5 === 1) {
        add('path', { d: 'M50 53 C36 43 34 28 40 20 C45 16 48 23 50 29 C53 18 58 16 62 22 C67 32 63 45 50 53 Z', fill: bloomColor, stroke: deepColor, 'stroke-width': 2 });
        add('path', { d: 'M50 50 Q46 36 48 25 M51 49 Q59 35 60 25', fill: 'none', stroke: lightColor, 'stroke-width': 2, 'stroke-linecap': 'round' });
    } else if (variety % 5 === 2) {
        [[42, 36], [51, 32], [59, 38], [54, 47], [44, 46]].forEach(([cx, cy], petal) => add('ellipse', { cx, cy, rx: 9, ry: 11, fill: petal % 2 ? lightColor : bloomColor, stroke: deepColor, 'stroke-width': 1.5, transform: 'rotate(' + (petal * 25 - 30) + ' ' + cx + ' ' + cy + ')' }));
        add('circle', { cx: 50, cy: 40, r: 6, fill: '#f6d16c', stroke: '#bd8944', 'stroke-width': 1.2 });
        add('path', { d: 'M45 39 Q50 34 55 40 Q50 47 45 39 Z', fill: '#fff0aa', stroke: '#cf9c4c', 'stroke-width': 1 });
    } else if (variety % 5 === 3) {
        for (let petal = 0; petal < 5; petal += 1) {
            add('ellipse', { cx: 50, cy: 29, rx: 10, ry: 18, fill: petal % 2 ? lightColor : bloomColor, stroke: deepColor, 'stroke-width': 1.4, transform: 'rotate(' + (petal * 72) + ' 50 43)' });
        }
        add('path', { d: 'M49 43 Q57 38 62 42 Q56 49 50 47', fill: '#f5d16e', stroke: '#b88643', 'stroke-width': 1.3 });
    } else {
        for (let petal = 0; petal < 6; petal += 1) {
            const angle = petal * 60;
            add('path', { d: 'M50 43 C43 34 40 27 45 22 C50 25 51 31 50 43 Z', fill: petal % 2 ? lightColor : bloomColor, stroke: deepColor, 'stroke-width': 1.3, transform: 'rotate(' + angle + ' 50 43)' });
        }
        add('circle', { cx: 50, cy: 43, r: 5, fill: '#f3cd61', stroke: '#b88643', 'stroke-width': 1.1 });
    }
    add('circle', { cx: 27, cy: 23, r: 2, fill: '#fffdf0', opacity: '.9' });
    return svg;
}

function gardenClock() {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Pacific/Galapagos',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date());
    const values = {};
    parts.forEach(part => { if (part.type !== 'literal') values[part.type] = part.value; });
    return {
        day: values.year + '-' + values.month + '-' + values.day,
        minute: Number(values.hour) * 60 + Number(values.minute)
    };
}

function gardenWaterHash(flowerId, day) {
    const value = String(flowerId).toLowerCase() + ':' + day;
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
    }
    return hash >>> 0;
}

function gardenWaterMinute(flower, day) {
    return gardenWaterHash(flower.id, day) % 1440;
}

function gardenFlowersToWater() {
    const { day, minute } = gardenClock();
    return gardenFlowers.filter(flower => !flower.removed_at && flower.watered_on !== day && gardenWaterMinute(flower, day) <= minute);
}

function gardenNextWaterWaitLabel() {
    const { day, minute } = gardenClock();
    const nextMinute = gardenFlowers
        .filter(flower => !flower.removed_at && flower.watered_on !== day)
        .map(flower => gardenWaterMinute(flower, day))
        .filter(requestMinute => requestMinute > minute)
        .sort((first, second) => first - second)[0];
    if (nextMinute === undefined) return '';
    const wait = nextMinute - minute;
    const hours = Math.floor(wait / 60);
    const remainder = wait % 60;
    return hours ? hours + ' h ' + remainder + ' min' : remainder + ' min';
}

function scheduleGardenWaterClockRepaint() {
    clearTimeout(gardenWaterClockTimer);
    const today = gardenClock().day;
    if (!gardenFlowers.some(flower => !flower.removed_at && flower.watered_on !== today)) return;
    const untilNextMinute = 60000 - (Date.now() % 60000) + 120;
    gardenWaterClockTimer = setTimeout(renderGarden, untilNextMinute);
}

function renderGarden() {
    if (!gardenBed || !gardenPlants) return;
    gardenBed.classList.toggle('is-watering', gardenWaterMode);
    gardenBed.classList.toggle('is-shoveling', gardenShovelMode);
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
    if (gardenCount) {
        const flowerLabel = visibleFlowers.length + (visibleFlowers.length === 1 ? ' flor' : ' flores') + ' en su jardín';
        const nextWaterWait = gardenNextWaterWaitLabel();
        const waterLabel = flowersToWater.length
            ? ' · ' + flowersToWater.length + (flowersToWater.length === 1 ? ' flor pide agua ahora' : ' flores piden agua ahora')
            : nextWaterWait
                ? ' · próxima flor en ' + nextWaterWait
                : visibleFlowers.length
                    ? ' · todas descansan hasta mañana'
                    : ' · pronto una flor pedirá agua';
        gardenCount.textContent = flowerLabel + waterLabel;
    }
    if (gardenRestoreButton) gardenRestoreButton.disabled = gardenBusy || removedFlowers.length === 0;
    if (gardenShowMessageButton) gardenShowMessageButton.disabled = gardenBusy || !selectedFlower;
    if (gardenWaterButton) {
        gardenWaterButton.disabled = gardenBusy || flowersToWater.length === 0;
        gardenWaterButton.setAttribute('aria-pressed', String(gardenWaterMode));
        gardenWaterButton.textContent = flowersToWater.length
            ? gardenWaterMode ? 'Toca una de las ' + flowersToWater.length + ' flores sedientas 💧' : 'Elegir flor para regar (' + flowersToWater.length + ') 💧'
            : 'Próxima flor en camino 🌿';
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
        item.className = 'garden-flower' + (needsWater ? ' needs-water' : '') + (isSelected ? ' is-selected' : '') + (flower.id === gardenWateringFlowerId ? ' is-watering' : '');
        item.style.setProperty('--flower-color', flower.color || '#e783a8');
        item.disabled = gardenBusy;
        const memory = gardenMemoryForFlower(flower);
        const flowerName = 'Flor de recuerdo ' + (memory && memory.title ? memory.title : index + 1);
        item.setAttribute('aria-label', gardenShovelMode ? 'Quitar ' + flowerName : flowerName + (needsWater ? ', necesita agua' : ', selecciona para ver el mensaje'));
        item.setAttribute('aria-pressed', String(isSelected));
        item.title = gardenShovelMode ? 'Retirar esta flor con la pala' : gardenWaterMode ? (needsWater ? 'Tócala para regarla' : 'Esta flor no necesita agua hoy') : needsWater ? 'Necesita agua hoy; selecciónala para ver su recuerdo' : 'Seleccionar y mostrar el recuerdo que hizo crecer esta flor';
        const bloom = document.createElement('span');
        bloom.className = 'garden-flower-bloom';
        bloom.append(createGardenFlowerArtwork(flower.color, index));
        const label = document.createElement('span');
        label.className = 'garden-flower-label';
        label.textContent = gardenWaterMode ? (needsWater ? 'Tócame 💧' : 'Está feliz 🌿') : needsWater ? 'Pide agua 💧' : 'Recuerdo ' + (index + 1);
        item.append(bloom, label);
        item.addEventListener('click', () => {
            if (gardenWaterMode && !gardenShovelMode) {
                if (!needsWater) {
                    selectedGardenFlowerId = flower.id;
                    setStatus(gardenStatus, 'Esta flor está hidratada; elijan una que pida agua 💧');
                    renderGarden();
                    return;
                }
                waterGardenFlower(flower);
                return;
            }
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
    scheduleGardenWaterClockRepaint();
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
        const rows = await supabaseRequest('/rest/v1/garden_flowers?select=id,memory_id,color,created_at,removed_at,watered_on&order=created_at.asc,id.asc&limit=1000');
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
        setStatus(gardenStatus, messageLoadFailed ? 'Las flores cargaron; algunos mensajes no están disponibles por ahora.' : 'Cada flor tiene su propio horario aleatorio; varias pueden pedir agua al mismo tiempo 🌷💧');
        renderGarden();
    } catch (error) {
        setStatus(gardenStatus, (error.message || 'No se pudo cargar el jardín.') + ' Ejecuta las migraciones supabase/add-virtual-garden-house.sql, supabase/add-garden-watering.sql, supabase/add-shared-store.sql, supabase/add-pet-store-expansion.sql y supabase/add-independent-flower-watering.sql en Supabase > SQL Editor.');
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
        if (gardenShovelMode) gardenWaterMode = false;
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

async function waterGardenFlower(flower) {
    if (gardenBusy || !flower || !gardenFlowersToWater().some(item => item.id === flower.id)) return;
    gardenBusy = true;
    gardenWaterMode = false;
    gardenWateringFlowerId = flower.id;
    renderGarden();
    try {
        const result = await supabaseRequest('/rest/v1/rpc/water_garden_flower', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_flower_id: flower.id, p_day: petDayKey() })
        });
        const updated = result && result.flower;
        if (!updated) throw new Error('Esta flor ya recibió agua desde otro dispositivo. Actualizando el jardín…');
        gardenFlowers = gardenFlowers.map(item => item.id === updated.id ? updated : item);
        sharedStore = Object.assign({}, sharedStore || { id: 1, items: [] }, {
            coins: Number(result.coins) || 0
        });
        renderStore();
        selectedGardenFlowerId = updated.id;
        gardenWaterMode = false;
        setStatus(gardenStatus, '¡El agua llegó a ' + ((gardenMemoryForFlower(updated)?.title) || 'esta flor de recuerdo') + '! Ganaron una moneda; cada otra flor conserva su propio horario 🪙💧🌷');
    } catch (error) {
        setStatus(gardenStatus, (error.message || 'No se pudo regar la flor.') + (error.status === 404 ? ' Ejecuta supabase/add-independent-flower-watering.sql en Supabase > SQL Editor.' : ''));
        await loadGardenFlowers();
    } finally {
        gardenBusy = false;
        gardenWateringFlowerId = null;
        renderGarden();
    }
}

if (gardenWaterButton) {
    gardenWaterButton.addEventListener('click', () => {
        if (gardenBusy || !gardenFlowersToWater().length) return;
        gardenWaterMode = !gardenWaterMode;
        if (gardenWaterMode) gardenShovelMode = false;
        setStatus(gardenStatus, gardenWaterMode ? 'Modo de riego: toca una flor que esté pidiendo agua para regarla 💧' : 'Modo de riego cerrado.');
        renderGarden();
    });
}

// El catálogo conserva los índices originales y añade objetos ilustrados para toda la casa.
const houseDecorTypes = ['Sofá', 'Sillón', 'Alfombra', 'Mesa', 'Lámpara', 'Planta', 'Estantería', 'Cuadro', 'Cortinas', 'Cojines', 'Jarrón', 'Reloj', 'Horno', 'Refrigerador', 'Estufa', 'Fregadero', 'Gabinetes', 'Microondas', 'Cama', 'Mesita de noche', 'Armario', 'Escritorio', 'Silla de comedor', 'Silla de escritorio', 'Lavadora', 'Espejo', 'Bañera', 'Lavabo', 'Ducha', 'Televisor', 'Chimenea', 'Candelabro', 'Computadora', 'Piano', 'Planta colgante'];
const houseDecorGroups = ['Sala', 'Sala', 'Sala', 'Comedor', 'Sala', 'Jardín', 'Estudio', 'Sala', 'Sala', 'Sala', 'Sala', 'Sala', 'Cocina', 'Cocina', 'Cocina', 'Cocina', 'Cocina', 'Cocina', 'Dormitorio', 'Dormitorio', 'Dormitorio', 'Estudio', 'Comedor', 'Estudio', 'Baño', 'Baño', 'Baño', 'Baño', 'Baño', 'Entretenimiento', 'Sala', 'Sala', 'Estudio', 'Entretenimiento', 'Jardín'];
const houseDecorCategories = ['Todo', 'De la tienda', 'Sala', 'Cocina', 'Comedor', 'Dormitorio', 'Estudio', 'Baño', 'Entretenimiento', 'Jardín'];
const houseFeaturedTypeOrder = [0, 12, 18, 21, 22, 29, 5, 16, 26, 33, 24, 30, 13, 15, 20, 32, 25, 34];
const houseSceneScales = [[1.34, 1.12], [1.06, 1.08], [1.34, .66], [1.2, .86], [.68, 1.16], [.74, 1.2], [1.08, 1.24], [.72, .74], [.88, 1.18], [.78, .78], [.62, .92], [.58, .76], [.78, 1.26], [.76, 1.34], [1.02, 1], [1.22, .88], [1.14, 1.02], [.78, .84], [1.45, 1.16], [.8, .9], [1.08, 1.28], [1.24, .9], [.84, 1.08], [.78, 1.08], [.8, 1.2], [.72, 1.24], [1.38, .82], [.96, .86], [.78, 1.2], [1.22, .88], [1.34, 1.08], [.84, 1.16], [.84, .92], [1.34, .96], [.78, 1.2]];
const houseDecorStyles = ['romántico', 'campestre', 'japonés', 'minimalista', 'bohemio', 'vintage', 'moderno', 'costero', 'floral', 'nórdico', 'art déco', 'mágico', 'mediterráneo', 'industrial', 'palaciego', 'de ensueño'];
const houseDecorColors = ['rosa pétalo', 'lavanda', 'menta', 'marfil', 'cielo', 'durazno', 'cereza', 'esmeralda', 'azul noche', 'dorado', 'crema', 'coral', 'lila', 'terracota', 'perla', 'chocolate'];
const houseDecorColorHex = {
    'rosa pétalo': '#e66f99', lavanda: '#9d82d0', menta: '#62b99d', marfil: '#ead9b5', cielo: '#68b3d6',
    durazno: '#ed9a7b', cereza: '#c84b69', esmeralda: '#388f71', 'azul noche': '#586995', dorado: '#c89b43',
    crema: '#ddc79a', coral: '#e57470', lila: '#bd7db5', terracota: '#b96e55', perla: '#b9bac4', chocolate: '#765044'
};
const houseDecorBookColors = ['#b95c71', '#5d9c8c', '#dfb45e', '#7d79af', '#78a8c4', '#c77e62'];
const houseDecorMaterials = [
    { name: 'de lino', luxury: false }, { name: 'de madera tallada', luxury: false },
    { name: 'de terciopelo', luxury: false }, { name: 'de mármol y oro', luxury: true }
];
const houseDecorationCatalog = [];
let sharedStore = null;
let storeFilter = 'all';
const storeProducts = [
    { id: 'outfit:santa-claus', category: 'outfit', title: 'Traje de Santa Claus', icon: '🎅', description: 'Abrigo de terciopelo rojo con ribetes de nieve y hebilla dorada.', price: 14, preview: true },
    { id: 'accessory:santa-hat', category: 'accessory', title: 'Gorro de Santa Claus', icon: '🎄', description: 'Gorrito de punta caída con pompón de algodón y un ramito de acebo.', price: 8, preview: true },
    { id: 'scene:snow-village', category: 'scene', title: 'Aldea de nieve', icon: '❄️', description: 'Una noche de Navidad entre pinos iluminados, copos de nieve y una cabaña encendida.', price: 16, preview: true },
    { id: 'outfit:mathematician', category: 'outfit', title: 'Matemático', icon: '📐', description: 'Chaleco de rombos, corbatín y una pizarrita con su fórmula favorita.', price: 18, preview: true },
    { id: 'outfit:manga-rage', category: 'outfit', title: 'Enojado de manga', icon: '💢', description: 'Chaqueta de rayos, cejas fruncidas y la chispa roja del enfado.', price: 20, preview: true },
    { id: 'accessory:reindeer-antlers', category: 'accessory', title: 'Astas de canela', icon: '🦌', description: 'Una diadema de reno con acebo y bayas rojas.', price: 12, preview: true },
    { id: 'accessory:starlight-headphones', category: 'accessory', title: 'Audífonos de galaxia', icon: '🎧', description: 'Auriculares índigo con estrellas doradas y almohadillas de lavanda.', price: 15, preview: true },
    { id: 'accessory:love-letter', category: 'accessory', title: 'Cartita de amor', icon: '💌', description: 'Un pequeño sobre con sello de corazón que lleva al cuello.', price: 8, preview: true },
    { id: 'accessory:butterfly-clip', category: 'accessory', title: 'Mariposa de cristal', icon: '🦋', description: 'Un broche de alas turquesa y violeta para su orejita.', price: 9, preview: true },
    { id: 'accessory:pilot-goggles', category: 'accessory', title: 'Gafas de aviador', icon: '🛩️', description: 'Gafas de cobre y cristal celeste para surcar las nubes.', price: 13, preview: true },
    { id: 'accessory:cherry-bells', category: 'accessory', title: 'Cerecitas sonoras', icon: '🍒', description: 'Un par de cerezas de rubí con hojas de menta en su collar.', price: 7, preview: true },
    { id: 'outfit:moon-pajamas', category: 'outfit', title: 'Pijama de luna', icon: '🌙', description: 'Un pijamita azul noche lleno de estrellitas.', price: 12 },
    { id: 'outfit:royal-cape', category: 'outfit', title: 'Capita real', icon: '👑', description: 'Una capa de terciopelo con broche de corazón.', price: 16 },
    { id: 'outfit:adventurer', category: 'outfit', title: 'Explorador del bosque', icon: '🌲', description: 'Un chaleco verde para las aventuras de Nube.', price: 14 },
    { id: 'outfit:cloud-hoodie', category: 'outfit', title: 'Hoodie de nubecita', icon: '☁️', description: 'Sudaderita celeste, suave y con una nube bordada.', price: 13 },
    { id: 'outfit:strawberry-picnic', category: 'outfit', title: 'Picnic de fresita', icon: '🍓', description: 'Overol rojo cereza con hojitas y botones de oro.', price: 16 },
    { id: 'outfit:astronaut', category: 'outfit', title: 'Pequeño astronauta', icon: '🚀', description: 'Traje espacial acolchado para explorar su universo.', price: 24 },
    { id: 'outfit:moon-wizard', category: 'outfit', title: 'Mago de la luna', icon: '🪄', description: 'Túnica de medianoche con estrellas y sombrero mágico.', price: 22 },
    { id: 'outfit:barista', category: 'outfit', title: 'Barista de corazones', icon: '☕', description: 'Delantal de cafetería con un latte dibujado en el pecho.', price: 18 },
    { id: 'outfit:detective', category: 'outfit', title: 'Detective de recuerdos', icon: '🕵️', description: 'Gabardina y gorrito para investigar quién dio más besitos.', price: 20 },
    { id: 'accessory:heart-glasses', category: 'accessory', title: 'Lentes de corazoncito', icon: '💗', description: 'Para mirar su mundo con mucho amor.', price: 8 },
    { id: 'accessory:flower-crown', category: 'accessory', title: 'Coronita de flores', icon: '🌼', description: 'Flores pequeñitas para su cabecita.', price: 9 },
    { id: 'accessory:star-scarf', category: 'accessory', title: 'Bufandita estelar', icon: '✨', description: 'Suave, calientita y con destellos.', price: 7 },
    { id: 'accessory:heart-chain', category: 'accessory', title: 'Cadena de corazón', icon: '💛', description: 'Un colgantito de corazón para Nube, completamente gratis.', price: 0, free: true },
    { id: 'accessory:xo-chain', category: 'accessory', title: 'Cadena XO estilo The Weeknd', icon: '✖️', description: 'Cadena plateada con un dije XO brillante.', price: 14 },
    { id: 'accessory:six-seven-collar', category: 'accessory', title: 'Collar SIX SEVEN', icon: '6️⃣', description: 'Un collar negro y dorado con su dije 67.', price: 11 },
    { id: 'accessory:moon-pendant', category: 'accessory', title: 'Dije de lunita', icon: '🌙', description: 'Una media luna dorada para pasear bajo las estrellas.', price: 10 },
    { id: 'accessory:strawberry-bandana', category: 'accessory', title: 'Pañuelo de fresitas', icon: '🍓', description: 'Un pañuelito rojo con semillas bordadas y hojas verdes.', price: 9 },
    { id: 'accessory:pearl-collar', category: 'accessory', title: 'Collar de perlas', icon: '🤍', description: 'Perlitas con un pequeño brillo rosa en el centro.', price: 12 },
    { id: 'scene:aurora', category: 'scene', title: 'Aurora boreal', icon: '🌌', description: 'Cielo nocturno con cintas verdes y violetas de luz.', price: 24 },
    { id: 'scene:cherry-blossom', category: 'scene', title: 'Atardecer de sakura', icon: '🌸', description: 'Un caminito rosado bajo pétalos de cerezo.', price: 18 },
    { id: 'scene:underwater', category: 'scene', title: 'Reino submarino', icon: '🫧', description: 'Agua turquesa, burbujitas y rayos de sol marinos.', price: 22 },
    { id: 'scene:starry-night', category: 'scene', title: 'Noche estrellada', icon: '🌠', description: 'Un cielo índigo con estrellas y una luna creciente.', price: 17 },
    { id: 'scene:rainy-window', category: 'scene', title: 'Ventana lluviosa', icon: '🌧️', description: 'Una tarde acogedora con lluvia y luces color miel.', price: 16 },
    { id: 'food:portion', category: 'food', title: 'Porción de comida', icon: '🍖', description: 'Una porción extra para consentir a Nube.', price: 2 },
    { id: 'decor:rose-arch', category: 'decor', title: 'Arco de rosas', icon: '🌹', description: 'Un arco romántico para cualquier habitación.', price: 18, decorId: 'rose-arch', group: 'Jardín', colorHex: '#d76f91' },
    { id: 'decor:moon-lamp', category: 'decor', title: 'Lámpara de luna', icon: '🌙', description: 'Luz cálida para iluminar su sala compartida.', price: 14, decorId: 'moon-lamp', group: 'Sala', colorHex: '#9a86c8' },
    { id: 'decor:heart-piano', category: 'decor', title: 'Piano de corazones', icon: '🎹', description: 'Un piano especial para llenar la sala de música.', price: 20, decorId: 'heart-piano', group: 'Sala', colorHex: '#cf6689' },
    { id: 'decor:wishing-well', category: 'decor', title: 'Pozo de los deseos', icon: '✨', description: 'Cada moneda trae un deseo bonito a su jardín.', price: 16, decorId: 'wishing-well', group: 'Jardín', colorHex: '#73a8a0' }
];
const petOutfits = new Set(['none', 'collar', 'sweater', 'bow', 'pajamas', 'bee', 'raincoat', 'crown', 'six-seven', 'scholar', 'maid', 'bandana', 'cat-ears', 'tuxedo', 'eggplant', 'pou']);
const petAccessories = new Set(['none']);
const petScenes = new Set(['garden', 'beach', 'forest', 'sunset', 'clouds', 'cafe', 'flower-field']);
for (const product of storeProducts) {
    const value = product.id.split(':')[1];
    if (product.category === 'outfit') petOutfits.add(value);
    if (product.category === 'accessory') petAccessories.add(value);
    if (product.category === 'scene') petScenes.add(value);
}
const storeCategoryNames = { outfit: 'Traje', accessory: 'Accesorio', scene: 'Escenario', food: 'Comida', decor: 'Decoración especial' };
houseDecorTypes.forEach((type, typeIndex) => {
    houseDecorStyles.forEach((style, styleIndex) => {
        houseDecorColors.forEach((color, colorIndex) => {
            houseDecorMaterials.forEach((material, materialIndex) => {
                houseDecorationCatalog.push({
                    id: [typeIndex, styleIndex, colorIndex, materialIndex].join('-'),
                    label: type + ' ' + style + ' ' + color + ' ' + houseDecorMaterials[materialIndex].name,
                    group: houseDecorGroups[typeIndex],
                    typeIndex,
                    styleIndex,
                    colorIndex,
                    colorName: color,
                    colorHex: houseDecorColorHex[color],
                    materialIndex,
                    materialName: material.name,
                    luxury: material.luxury || style === 'palaciego'
                });
            });
        });
    });
});

storeProducts.filter(item => item.category === 'decor').forEach((product, index) => {
    houseDecorationCatalog.push({
        id: 'special:' + product.decorId,
        label: product.title,
        group: product.group,
        typeIndex: houseDecorTypes.length + index,
        styleIndex: 15,
        colorIndex: 0,
        colorName: 'especial',
        colorHex: product.colorHex,
        materialIndex: 3,
        materialName: 'de colección',
        luxury: false,
        specialId: product.decorId
    });
});

const houseFloorRooms = [
    { floor: 1, title: 'Planta baja', key: 'ground', rooms: [['sala', 'Sala de nosotros'], ['recuerdos', 'Habitación de recuerdos'], ['comedor', 'Comedor'], ['cocina', 'Cocina'], ['jardin', 'Jardín de invierno']] },
    { floor: 2, title: 'Segundo piso', key: 'upper', rooms: [['dormitorio', 'Dormitorio'], ['suenos', 'Habitación de sueños'], ['estudio', 'Estudio'], ['bano', 'Baño'], ['balcon', 'Balcón'], ['lectura', 'Rincón de lectura']] },
    { floor: 3, title: 'Tercer piso', key: 'attic', rooms: [['cine', 'Cine en casa'], ['suite', 'Suite de sueños'], ['taller', 'Taller creativo'], ['observatorio', 'Observatorio'], ['secreto', 'Habitación secreta']] }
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
const houseSearchCategory = new Map();
const houseOpenRooms = new Set();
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

function houseDecorationPositionKey(floorKey, roomKey, decorationId) {
    return floorKey + ':' + roomKey + ':' + decorationId;
}

function houseSceneColumns(total) {
    if (total <= 4) return Math.max(1, total);
    return total <= 8 ? 4 : total <= 15 ? 5 : 6;
}

function houseDefaultDecorationPosition(index, total = 8) {
    const columns = houseSceneColumns(total);
    const rows = Math.max(1, Math.ceil(total / columns));
    const column = index % columns;
    const row = Math.floor(index / columns);
    const itemsInRow = Math.min(columns, total - row * columns);
    const centeredColumn = (columns - itemsInRow) / 2 + column + .5;
    return {
        x: 8 + (centeredColumn * 84 / columns),
        y: rows === 1 ? 65 : 10 + ((row + .5) * 80 / rows)
    };
}

function houseDecorationPosition(floorKey, roomKey, decorationId, index, total = 8) {
    const positions = virtualHouse && virtualHouse.decorations && virtualHouse.decorations.__positions;
    const saved = positions && positions[houseDecorationPositionKey(floorKey, roomKey, decorationId)];
    return saved && Number.isFinite(Number(saved.x)) && Number.isFinite(Number(saved.y))
        ? { x: Number(saved.x), y: Number(saved.y) }
        : houseDefaultDecorationPosition(index, total);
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

let houseArtworkSequence = 0;
const houseSvgNamespace = 'http://www.w3.org/2000/svg';

function houseMixColor(source, target, weight) {
    const sourceHex = String(source || '#c982a0').replace('#', '');
    const targetHex = String(target || '#ffffff').replace('#', '');
    if (sourceHex.length !== 6 || targetHex.length !== 6) return source || '#c982a0';
    const result = [0, 2, 4].map(offset => {
        const start = parseInt(sourceHex.slice(offset, offset + 2), 16);
        const end = parseInt(targetHex.slice(offset, offset + 2), 16);
        return Math.round(start + (end - start) * weight).toString(16).padStart(2, '0');
    });
    return '#' + result.join('');
}

function createSpecialHouseDecorationArtwork(item, className) {
    const svg = document.createElementNS(houseSvgNamespace, 'svg');
    svg.setAttribute('viewBox', '0 0 120 90');
    svg.setAttribute('class', className || 'house-art-svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const add = (tag, attrs) => {
        const node = document.createElementNS(houseSvgNamespace, tag);
        Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, String(value)));
        svg.append(node);
        return node;
    };
    if (item.specialId === 'rose-arch') {
        add('path', { d: 'M23 79V34Q23 8 60 8t37 26v45M28 36Q60 13 92 36', fill: 'none', stroke: '#8a6b57', 'stroke-width': 8, 'stroke-linecap': 'round' });
        add('path', { d: 'M30 77V38Q30 21 60 21t30 17v39', fill: 'none', stroke: '#78a878', 'stroke-width': 4 });
        [[29,35],[38,22],[52,18],[68,18],[83,23],[91,38],[30,55],[90,59]].forEach(([cx,cy], i) => {
            add('circle', { cx, cy, r: i % 2 ? 7 : 8, fill: i % 3 ? '#df7895' : '#f2b7c6', stroke: '#fff0de', 'stroke-width': 2 });
            add('circle', { cx, cy, r: 2.4, fill: '#f8dc86' });
        });
        add('path', { d: 'M35 60q-13-9-16 2 8 8 17 5m48-8q13-9 16 2-8 8-17 5', fill: '#78a878', stroke: '#537c5b', 'stroke-width': 2 });
    } else if (item.specialId === 'moon-lamp') {
        add('ellipse', { cx: 60, cy: 80, rx: 36, ry: 5, fill: '#8e7794', opacity: '.28' });
        add('path', { d: 'M60 13C34 21 35 56 57 66 37 65 26 52 26 39 26 20 41 8 60 13Z', fill: '#a58bd4', stroke: '#635781', 'stroke-width': 3 });
        add('path', { d: 'M58 65h5v11h-5zM45 77h32v6H45z', fill: '#d7b66a', stroke: '#977b42', 'stroke-width': 2 });
        [[76,25],[87,41],[73,49]].forEach(([cx,cy]) => add('path', { d: `M${cx} ${cy-6}v12M${cx-6} ${cy}h12`, stroke: '#f7dc8e', 'stroke-width': 3, 'stroke-linecap': 'round' }));
        add('circle', { cx: 61, cy: 40, r: 37, fill: '#ffe8a5', opacity: '.16' });
    } else if (item.specialId === 'heart-piano') {
        add('path', { d: 'M25 36h70v42H25z', rx: 4, fill: '#383445', stroke: '#211f2f', 'stroke-width': 3 });
        add('path', { d: 'M31 39h58v18H31z', fill: '#df83a4', stroke: '#873f65', 'stroke-width': 2 });
        add('path', { d: 'M32 58h56v19H32z', fill: '#fff7eb', stroke: '#e4d2c4', 'stroke-width': 2 });
        [39,48,57,66,75,84].forEach(x => add('path', { d: `M${x} 58v12`, stroke: '#b5a1a5', 'stroke-width': 1 }));
        add('path', { d: 'M48 20c-8-10-21 0 0 17 21-17 8-27 0-17z', fill: '#eea2bb', stroke: '#fff0f4', 'stroke-width': 2 });
        add('path', { d: 'M20 80h80', stroke: '#8e7691', 'stroke-width': 5, 'stroke-linecap': 'round' });
    } else if (item.specialId === 'wishing-well') {
        add('ellipse', { cx: 60, cy: 80, rx: 42, ry: 5, fill: '#6e8d7b', opacity: '.28' });
        add('path', { d: 'M28 42h64l-8 37H36z', fill: '#86b9ad', stroke: '#4f8278', 'stroke-width': 3 });
        add('path', { d: 'M23 42l37-26 37 26z', fill: '#d87d98', stroke: '#9b526d', 'stroke-width': 3, 'stroke-linejoin': 'round' });
        add('ellipse', { cx: 60, cy: 44, rx: 25, ry: 9, fill: '#4c6c79', stroke: '#e6d8bc', 'stroke-width': 3 });
        add('path', { d: 'M43 37V18m34 19V18m-34 0q17-13 34 0', fill: 'none', stroke: '#946b58', 'stroke-width': 4, 'stroke-linecap': 'round' });
        add('path', { d: 'M60 28l2 5 6 .5-4.5 3.5 1.5 6-5-3-5 3 1.5-6-4.5-3.5 6-.5z', fill: '#f5dc83' });
        add('circle', { cx: 60, cy: 58, r: 4, fill: '#ffe79a' });
    }
    return svg;
}

function createHouseDecorationArtwork(item, className) {
    if (item.specialId) return createSpecialHouseDecorationArtwork(item, className);
    const svg = document.createElementNS(houseSvgNamespace, 'svg');
    svg.setAttribute('viewBox', '0 0 120 90');
    svg.setAttribute('class', className || 'house-art-svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.dataset.material = String(item.materialIndex);
    svg.dataset.style = String(item.styleIndex);

    const color = item.colorHex || '#d77e9d';
    const light = houseMixColor(color, '#ffffff', .54);
    const soft = houseMixColor(color, '#fff8ee', .28);
    const deep = houseMixColor(color, '#342531', .4);
    const ink = houseMixColor(color, '#332934', .5);
    const trim = item.materialIndex === 3 ? '#d8b45d' : item.materialIndex === 1 ? '#936b49' : light;
    const gradientId = 'house-art-gradient-' + (++houseArtworkSequence);
    const add = (tag, attributes, parent = svg) => {
        const node = document.createElementNS(houseSvgNamespace, tag);
        Object.entries(attributes || {}).forEach(([name, value]) => node.setAttribute(name, String(value)));
        parent.append(node);
        return node;
    };
    const defs = add('defs', {});
    const gradient = add('linearGradient', { id: gradientId, x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    add('stop', { offset: '0%', 'stop-color': light }, gradient);
    add('stop', { offset: '48%', 'stop-color': color }, gradient);
    add('stop', { offset: '100%', 'stop-color': deep }, gradient);
    const fill = 'url(#' + gradientId + ')';
    const path = (d, fillColor, stroke = ink, width = 1.5, extra = {}) => add('path', Object.assign({ d, fill: fillColor, stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, extra));
    const line = (x1, y1, x2, y2, stroke = trim, width = 1.5, extra = {}) => add('path', Object.assign({ d: 'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round' }, extra));
    const rect = (x, y, width, height, rx, fillColor, stroke = ink, strokeWidth = 1.5, extra = {}) => add('rect', Object.assign({ x, y, width, height, rx, fill: fillColor, stroke, 'stroke-width': strokeWidth }, extra));
    const ellipse = (cx, cy, rx, ry, fillColor, stroke = ink, strokeWidth = 1.5, extra = {}) => add('ellipse', Object.assign({ cx, cy, rx, ry, fill: fillColor, stroke, 'stroke-width': strokeWidth }, extra));
    ellipse(60, 82, 42, 4, 'rgba(77,57,68,.15)', 'none', 0);

    switch (item.typeIndex) {
        case 0: // Sofá
            rect(23, 61, 8, 17, 3, deep, 'none', 0);
            rect(89, 61, 8, 17, 3, deep, 'none', 0);
            path('M21 43 Q18 39 20 31 Q21 24 29 23 L91 23 Q99 24 100 32 L100 48 Z', fill, ink, 2);
            path('M19 39 Q10 36 10 44 L10 57 Q10 63 17 64 L24 63 L24 42 Z', fill, ink, 2);
            path('M96 42 L96 63 L103 64 Q110 63 110 57 L110 44 Q110 36 101 39 Z', fill, ink, 2);
            rect(20, 47, 80, 19, 8, soft, ink, 1.8);
            rect(27, 46, 29, 17, 6, fill, trim, 1.4);
            rect(57, 46, 36, 17, 6, fill, trim, 1.4);
            line(56, 48, 56, 61, ink, 1);
            line(33, 50, 49, 50, light, 1.2);
            line(64, 50, 84, 50, light, 1.2);
            ellipse(42, 55, 1.2, 1.2, trim, 'none', 0);
            ellipse(74, 55, 1.2, 1.2, trim, 'none', 0);
            break;
        case 1: // Sillón
            rect(36, 63, 7, 14, 3, deep, 'none', 0);
            rect(77, 63, 7, 14, 3, deep, 'none', 0);
            path('M34 46 L34 32 Q35 22 45 21 L75 21 Q85 22 86 32 L86 49 Z', fill, ink, 2);
            path('M33 42 Q24 38 24 47 L24 59 Q25 65 33 65 L39 61 L39 44 Z', fill, ink, 2);
            path('M81 44 L81 61 L87 65 Q95 65 96 59 L96 47 Q96 38 87 42 Z', fill, ink, 2);
            rect(34, 47, 52, 17, 7, soft, ink, 1.7);
            path('M45 31 Q60 25 75 31 L75 43 Q60 48 45 43 Z', light, trim, 1.2);
            line(45, 50, 75, 50, trim, 1.2);
            ellipse(60, 37, 2, 2, color, 'none', 0);
            break;
        case 2: // Alfombra
            ellipse(60, 55, 49, 26, fill, ink, 2);
            ellipse(60, 55, 41, 20, 'none', trim, 2);
            ellipse(60, 55, 32, 14, 'none', light, 1.4);
            path('M60 42 C55 48 49 49 48 55 C48 61 56 62 60 68 C64 62 72 61 72 55 C71 49 65 48 60 42 Z', soft, trim, 1.4);
            [0, 1, 2, 3, 4, 5].forEach(index => {
                const x = 31 + index * 11;
                line(x, 36, x + 4, 40, trim, 1.2);
                line(x + 4, 70, x, 74, trim, 1.2);
            });
            break;
        case 3: // Mesa
            path('M35 43 L40 73 L47 73 L50 45 Z', deep, ink, 1.5);
            path('M71 45 L74 73 L81 73 L85 43 Z', deep, ink, 1.5);
            path('M18 35 Q60 20 102 35 L96 48 Q60 59 24 48 Z', fill, ink, 2);
            path('M26 38 Q60 27 94 38', 'none', trim, 2);
            ellipse(60, 38, 28, 5, soft, 'none', 0);
            line(43, 40, 48, 43, light, 1.2);
            line(76, 40, 80, 43, light, 1.2);
            break;
        case 4: // Lámpara
            ellipse(60, 39, 31, 30, houseMixColor(color, '#fff4c6', .8), 'none', 0, { opacity: '.42' });
            path('M39 19 Q60 11 81 19 L73 45 Q60 51 47 45 Z', fill, ink, 1.8);
            path('M43 21 Q60 16 77 21', 'none', trim, 2);
            line(60, 46, 60, 69, trim, 4);
            path('M49 72 Q60 66 71 72 L78 77 Q60 83 42 77 Z', fill, ink, 1.7);
            ellipse(60, 72, 10, 2.5, soft, trim, 1);
            line(49, 29, 52, 40, light, 1.2);
            break;
        case 5: // Planta
            path('M43 54 L77 54 L72 78 Q60 83 48 78 Z', fill, ink, 1.8);
            ellipse(60, 55, 18, 4, soft, trim, 1.4);
            line(60, 55, 60, 25, '#4b936b', 2.2);
            path('M59 43 Q38 39 38 27 Q52 27 60 39 Z', houseMixColor(color, '#4e9b6a', .42), '#478e68', 1.2);
            path('M61 39 Q67 22 83 20 Q84 34 64 43 Z', houseMixColor(color, '#4c9a6a', .35), '#478e68', 1.2);
            path('M58 32 Q45 21 51 12 Q65 17 61 31 Z', houseMixColor(color, '#65ae70', .38), '#478e68', 1.2);
            path('M62 49 Q76 38 88 43 Q81 56 62 53 Z', houseMixColor(color, '#58a66c', .36), '#478e68', 1.2);
            line(52, 59, 68, 59, light, 1.2);
            break;
        case 6: // Estantería
            rect(27, 16, 66, 62, 4, 'none', ink, 3);
            rect(31, 22, 58, 4, 1, fill, trim, 1);
            rect(31, 40, 58, 4, 1, fill, trim, 1);
            rect(31, 59, 58, 4, 1, fill, trim, 1);
            [0, 1, 2].forEach(row => {
                const y = 28 + row * 18;
                for (let index = 0; index < 6; index += 1) {
                    const bookColor = houseDecorBookColors[(index + row + item.colorIndex) % houseDecorBookColors.length];
                    const h = 8 + ((index * 3 + row + item.styleIndex) % 7);
                    rect(34 + index * 9, y + (14 - h), 7, h, 1, bookColor, houseMixColor(bookColor, '#342531', .18), .8);
                    line(35, y + 12, 39, y + 12, '#fff3dc', .7);
                }
            });
            rect(23, 76, 74, 4, 1, deep, 'none', 0);
            break;
        case 7: // Cuadro
            rect(20, 11, 80, 66, 3, fill, trim, 4);
            rect(27, 18, 66, 52, 1, '#f9efd9', ink, 1.2);
            rect(31, 22, 58, 44, 1, houseMixColor(color, '#eaf7ff', .78), 'none', 0);
            ellipse(74, 33, 8, 8, houseMixColor(color, '#f5d478', .64), 'none', 0);
            path('M32 57 Q45 40 57 51 Q68 36 88 52 L88 65 L32 65 Z', houseMixColor(color, '#619f7d', .3), 'none', 0);
            path('M32 61 Q47 51 58 59 Q74 47 88 58 L88 66 L32 66 Z', houseMixColor(color, '#547b97', .25), 'none', 0);
            if (item.styleIndex % 3 === 0) {
                ellipse(44, 39, 2, 2, trim, 'none', 0);
                ellipse(52, 34, 1.5, 1.5, trim, 'none', 0);
            }
            break;
        case 8: // Cortinas
            line(22, 16, 98, 16, trim, 3);
            ellipse(20, 16, 3, 3, deep, trim, 1);
            ellipse(100, 16, 3, 3, deep, trim, 1);
            path('M28 20 Q42 22 43 29 L43 70 Q34 77 25 72 L28 20 Z', fill, ink, 1.7);
            path('M92 20 Q78 22 77 29 L77 70 Q86 77 95 72 L92 20 Z', fill, ink, 1.7);
            path('M33 25 Q38 29 34 67', 'none', light, 1.3);
            path('M87 25 Q82 29 86 67', 'none', light, 1.3);
            path('M39 49 Q44 43 48 49 Q44 55 39 49 Z', trim, 'none', 0);
            path('M81 49 Q76 43 72 49 Q76 55 81 49 Z', trim, 'none', 0);
            break;
        case 9: // Cojines
            path('M26 34 Q28 24 39 25 L81 25 Q92 26 94 35 L91 64 Q88 73 79 73 L40 73 Q28 72 27 63 Z', fill, ink, 2);
            path('M35 35 Q60 43 85 35 M35 63 Q60 55 85 63', 'none', trim, 1.4);
            if (item.styleIndex % 4 === 0) {
                path('M60 41 C56 35 47 39 52 46 L60 53 L68 46 C73 39 64 35 60 41 Z', light, trim, 1.2);
            } else {
                path('M60 39 L72 49 L60 59 L48 49 Z', soft, trim, 1.2);
            }
            line(34, 30, 38, 35, light, 1.1);
            line(82, 30, 86, 35, light, 1.1);
            break;
        case 10: // Jarrón
            line(60, 49, 43, 21, '#548e66', 1.8);
            line(60, 49, 58, 14, '#548e66', 1.8);
            line(60, 49, 77, 20, '#548e66', 1.8);
            path('M59 36 Q46 31 45 23 Q56 23 60 34 Z', '#73ae76', '#4f8f64', 1);
            path('M62 32 Q69 22 77 22 Q76 31 63 36 Z', '#7fbb7d', '#4f8f64', 1);
            [43, 58, 77].forEach((x, index) => {
                ellipse(x, [20, 13, 19][index], 5, 5, fill, trim, 1);
                ellipse(x - 1, [19, 12, 18][index], 1.2, 1.2, light, 'none', 0);
            });
            path('M48 48 Q44 58 48 74 Q60 82 72 74 Q76 58 72 48 L68 40 L52 40 Z', fill, ink, 2);
            rect(52, 38, 16, 7, 3, soft, trim, 1.1);
            line(52, 61, 68, 61, light, 1.2);
            break;
        case 11: // Reloj
            ellipse(60, 46, 34, 34, fill, trim, 4);
            ellipse(60, 46, 27, 27, '#fff8e9', ink, 1.3);
            ellipse(60, 46, 2.5, 2.5, trim, ink, .8);
            for (let mark = 0; mark < 12; mark += 1) {
                const angle = mark * Math.PI / 6;
                const outerX = 60 + Math.sin(angle) * 23;
                const outerY = 46 - Math.cos(angle) * 23;
                const innerX = 60 + Math.sin(angle) * (mark % 3 === 0 ? 18 : 20);
                const innerY = 46 - Math.cos(angle) * (mark % 3 === 0 ? 18 : 20);
                line(innerX, innerY, outerX, outerY, mark % 3 === 0 ? trim : deep, mark % 3 === 0 ? 1.8 : 1);
            }
            line(60, 46, 60, 30, ink, 2.1);
            line(60, 46, 72, 52, ink, 1.8);
            break;
        case 12: // Horno con vidrio, mandos y bandejas.
            rect(34, 13, 52, 65, 7, fill, ink, 2.4);
            rect(40, 34, 40, 31, 4, deep, ink, 1.4);
            rect(44, 38, 32, 21, 3, houseMixColor(color, '#f7e8d2', .38), trim, 1.2);
            line(46, 56, 74, 56, trim, 1.4);
            [43, 54, 66, 77].forEach(x => ellipse(x, 24, 2.1, 2.1, soft, ink, .8));
            line(47, 71, 73, 71, light, 1.3);
            break;
        case 13: // Refrigerador de dos puertas.
            rect(37, 10, 46, 70, 6, fill, ink, 2.2);
            line(39, 38, 81, 38, trim, 1.5);
            rect(74, 18, 3, 14, 1.5, trim, 'none', 0);
            rect(74, 46, 3, 23, 1.5, trim, 'none', 0);
            line(43, 15, 77, 15, light, 1.2);
            break;
        case 14: // Estufa compacta con cuatro quemadores.
            rect(27, 31, 66, 40, 5, fill, ink, 2);
            rect(32, 56, 56, 11, 2, deep, trim, 1.2);
            rect(22, 25, 76, 9, 3, soft, ink, 1.7);
            [[40, 29], [58, 29], [77, 29], [68, 18]].forEach(([x, y]) => {
                ellipse(x, y, 5, 2.8, 'none', deep, 1.1);
                ellipse(x, y, 2.3, 1.2, 'none', trim, .8);
            });
            [40, 59, 78].forEach(x => ellipse(x, 42, 2, 2, trim, ink, .7));
            break;
        case 15: // Fregadero de cocina con grifo curvo.
            rect(19, 41, 82, 13, 4, fill, ink, 2);
            rect(28, 53, 64, 23, 3, deep, ink, 1.5);
            path('M42 40 Q43 24 58 25 Q71 25 69 38', 'none', trim, 3);
            path('M40 42 Q60 34 80 42 Q78 52 60 52 Q42 52 40 42 Z', soft, ink, 1.3);
            ellipse(62, 47, 2, 1, trim, 'none', 0);
            break;
        case 16: // Gabinetes con puertas, tiradores y cubierta.
            rect(22, 24, 76, 12, 3, deep, ink, 1.7);
            rect(24, 38, 72, 36, 3, fill, ink, 2);
            line(60, 40, 60, 71, trim, 1.2);
            rect(30, 43, 24, 25, 3, soft, trim, 1.1);
            rect(66, 43, 24, 25, 3, soft, trim, 1.1);
            ellipse(51, 55, 1.5, 1.5, trim, 'none', 0);
            ellipse(69, 55, 1.5, 1.5, trim, 'none', 0);
            line(28, 28, 92, 28, light, 1.2);
            break;
        case 17: // Microondas con ventana y panel de control.
            rect(23, 26, 75, 43, 7, fill, ink, 2);
            rect(30, 33, 45, 28, 4, deep, ink, 1.5);
            rect(34, 37, 36, 20, 3, houseMixColor(color, '#c8e9e9', .46), trim, 1);
            line(76, 34, 76, 60, trim, 1.2);
            [39, 48, 57].forEach(y => ellipse(86, y, 2, 2, soft, ink, .7));
            break;
        case 18: // Cama con cabecera acolchada y ropa de cama.
            rect(21, 23, 12, 51, 4, deep, ink, 2);
            rect(29, 45, 71, 30, 9, fill, ink, 1.8);
            rect(31, 39, 31, 17, 7, '#fff8ed', trim, 1.2);
            rect(64, 39, 32, 17, 7, soft, trim, 1.2);
            path('M32 58 Q60 65 97 57 L93 73 L35 73 Z', fill, ink, 1.2);
            line(36, 67, 91, 67, light, 1.2);
            break;
        case 19: // Mesita con cajón y lámpara de noche.
            rect(37, 43, 46, 31, 4, fill, ink, 1.8);
            rect(42, 49, 36, 13, 3, soft, trim, 1.1);
            ellipse(60, 55, 1.5, 1.5, trim, 'none', 0);
            rect(43, 72, 6, 7, 2, deep, 'none', 0);
            rect(71, 72, 6, 7, 2, deep, 'none', 0);
            path('M49 34 Q60 28 71 34 L67 43 L53 43 Z', light, trim, 1.1);
            line(60, 43, 60, 47, trim, 2);
            break;
        case 20: // Armario alto con puertas dobles.
            rect(30, 9, 60, 71, 5, fill, ink, 2.2);
            rect(34, 14, 25, 61, 3, soft, trim, 1.1);
            rect(61, 14, 25, 61, 3, soft, trim, 1.1);
            line(60, 13, 60, 76, ink, 1.2);
            ellipse(55, 45, 1.5, 1.5, trim, 'none', 0);
            ellipse(65, 45, 1.5, 1.5, trim, 'none', 0);
            rect(37, 20, 19, 2, 1, light, 'none', 0);
            break;
        case 21: // Escritorio con cajones y patas.
            rect(22, 37, 76, 12, 4, fill, ink, 1.8);
            path('M31 48 L35 76 L42 76 L44 49 Z', deep, ink, 1.2);
            path('M77 49 L79 76 L86 76 L90 48 Z', deep, ink, 1.2);
            rect(25, 49, 21, 21, 3, soft, trim, 1);
            line(29, 57, 42, 57, trim, 1);
            ellipse(37, 64, 1.5, 1.5, trim, 'none', 0);
            path('M48 34 Q60 28 72 34 L72 37 L48 37 Z', light, 'none', 0);
            break;
        case 22: // Silla de comedor con respaldo curvo.
            path('M40 19 Q60 12 80 19 L78 49 L42 49 Z', fill, ink, 2);
            rect(38, 45, 44, 10, 5, soft, trim, 1.2);
            path('M42 54 L45 76 L51 76 L53 55 Z', deep, ink, 1.1);
            path('M67 55 L69 76 L75 76 L78 54 Z', deep, ink, 1.1);
            path('M46 25 Q60 19 74 25 L73 41 Q60 45 47 41 Z', 'none', light, 1.2);
            break;
        case 23: // Silla de escritorio giratoria con ruedas.
            path('M40 20 Q60 13 80 20 L78 47 L42 47 Z', fill, ink, 2);
            rect(39, 44, 42, 10, 5, soft, trim, 1.3);
            line(60, 55, 60, 69, deep, 3);
            line(42, 69, 78, 69, deep, 3);
            line(60, 69, 46, 77, deep, 2);
            line(60, 69, 74, 77, deep, 2);
            [43, 77, 45, 75].forEach((x, index) => ellipse(x, index < 2 ? 70 : 78, 3, 2, trim, ink, .7));
            break;
        case 24: // Lavadora frontal.
            rect(34, 12, 52, 67, 6, fill, ink, 2.2);
            rect(40, 18, 40, 10, 2, soft, trim, 1);
            ellipse(60, 52, 17, 17, deep, ink, 1.4);
            ellipse(60, 52, 12, 12, houseMixColor(color, '#b7e5e7', .48), trim, 1.4);
            path('M52 53 Q60 43 68 53 Q62 61 54 59 Z', 'none', light, 1.1);
            [45, 52, 70].forEach(x => ellipse(x, 23, 1.4, 1.4, trim, 'none', 0));
            break;
        case 25: // Espejo oval con marco tallado.
            path('M60 10 C84 12 92 34 86 53 C81 72 71 81 60 82 C49 81 39 72 34 53 C28 34 36 12 60 10 Z', fill, trim, 3);
            path('M60 17 C78 18 84 36 79 52 C75 66 68 74 60 75 C52 74 45 66 41 52 C36 36 42 18 60 17 Z', houseMixColor(color, '#e9f8fb', .75), ink, 1.2);
            path('M48 29 Q58 22 67 27', 'none', '#fff', 2, { opacity: '.76' });
            break;
        case 26: // Bañera con patas redondeadas.
            path('M17 40 Q18 34 27 34 L93 34 Q102 34 103 40 L98 63 Q94 76 82 76 L38 76 Q25 75 21 63 Z', fill, ink, 2);
            path('M22 42 Q60 48 98 42', 'none', soft, 2);
            path('M29 74 L27 81 M91 74 L93 81', 'none', trim, 3);
            line(48, 51, 72, 51, light, 1);
            break;
        case 27: // Lavabo de pedestal.
            path('M29 25 Q60 14 91 25 L88 42 Q60 50 32 42 Z', fill, ink, 1.8);
            path('M39 43 L81 43 L74 77 L46 77 Z', deep, ink, 1.4);
            path('M42 29 Q60 23 78 29 Q76 39 60 40 Q44 39 42 29 Z', soft, trim, 1);
            path('M54 23 Q54 14 62 14 Q69 14 68 22', 'none', trim, 2.2);
            line(60, 42, 60, 46, trim, 1.3);
            break;
        case 28: // Ducha con mampara y rociador.
            line(38, 15, 38, 74, trim, 3);
            line(82, 15, 82, 74, trim, 3);
            line(38, 17, 82, 17, trim, 3);
            rect(42, 22, 35, 48, 3, houseMixColor(color, '#dff5f7', .72), ink, 1.2, { opacity: '.75' });
            path('M58 25 Q58 14 70 14 L75 18', 'none', deep, 2.5);
            line(75, 19, 79, 22, deep, 2);
            [0, 1, 2, 3].forEach(index => line(70 + index * 3, 27, 68 + index * 3, 32, '#71b8d0', 1));
            line(32, 76, 89, 76, deep, 2);
            break;
        case 29: // Televisor panorámico con base.
            rect(17, 19, 86, 49, 6, deep, ink, 2.4);
            rect(22, 24, 76, 39, 3, houseMixColor(color, '#d9f0f5', .64), trim, 1.2);
            path('M24 54 Q43 37 57 50 Q77 33 96 50 L96 61 L24 61 Z', houseMixColor(color, '#779c8a', .36), 'none', 0);
            line(60, 68, 60, 76, trim, 2.5);
            line(44, 77, 76, 77, deep, 2.5);
            ellipse(94, 22, 1.2, 1.2, '#fff', 'none', 0);
            break;
        case 30: // Chimenea con fuego y repisa.
            rect(25, 24, 70, 52, 5, fill, ink, 2);
            rect(34, 39, 52, 34, 5, deep, ink, 1.4);
            path('M60 67 C44 59 55 49 59 43 C62 52 75 55 65 67 Z', '#f4a053', '#bf664b', 1.1);
            path('M60 67 C54 61 61 57 62 53 C69 60 65 64 60 67 Z', '#ffe07c', 'none', 0);
            rect(18, 19, 84, 8, 4, soft, trim, 1.3);
            line(36, 32, 84, 32, light, 1.2);
            break;
        case 31: // Candelabro de brazos curvos y luces cálidas.
            line(60, 12, 60, 27, trim, 2.4);
            path('M60 26 C48 26 50 38 39 38 C31 38 34 49 27 49 M60 26 C72 26 70 38 81 38 C89 38 86 49 93 49', 'none', trim, 2.5);
            [27, 60, 93].forEach((x, index) => {
                line(x, 48, x, 53, trim, 1.5);
                path('M' + (x - 6) + ' 57 Q' + x + ' 51 ' + (x + 6) + ' 57 L' + (x + 4) + ' 63 L' + (x - 4) + ' 63 Z', houseMixColor(color, '#fff0ad', .64), trim, 1);
                ellipse(x, 55, 3, 3, '#fff0a7', 'none', 0, { opacity: '.82' });
            });
            break;
        case 32: // Computadora de escritorio con monitor y teclado.
            rect(28, 13, 64, 44, 5, deep, ink, 2);
            rect(33, 18, 54, 33, 2, houseMixColor(color, '#d8eff9', .66), trim, 1.2);
            path('M35 43 Q47 31 59 41 Q73 27 85 40 L85 49 L35 49 Z', houseMixColor(color, '#81b796', .34), 'none', 0);
            line(60, 57, 60, 68, trim, 2.5);
            line(48, 69, 72, 69, trim, 2.5);
            rect(35, 73, 50, 7, 2, fill, ink, 1);
            [42, 50, 58, 66, 74].forEach(x => line(x, 75, x + 3, 75, light, .7));
            break;
        case 33: // Piano de cola compacto con teclas.
            path('M19 35 Q34 21 51 29 L100 31 L96 50 L83 50 L80 76 L72 76 L70 50 L42 50 L39 76 L31 76 L29 50 L18 50 Z', fill, ink, 2);
            line(25, 42, 91, 42, trim, 1.2);
            for (let key = 0; key < 9; key += 1) line(31 + key * 6, 43, 31 + key * 6, 50, '#fff8e8', .8);
            [36, 48, 60, 72, 84].forEach(x => rect(x, 43, 3, 4, 1, deep, 'none', 0));
            break;
        case 34: // Planta colgante con maceta y hojas en cascada.
            line(60, 7, 60, 25, trim, 2);
            line(39, 7, 81, 7, trim, 2);
            path('M42 25 Q60 17 78 25 L74 44 Q60 51 46 44 Z', fill, ink, 1.8);
            line(60, 44, 60, 68, '#4b936b', 2);
            path('M59 34 Q43 29 42 18 Q54 18 60 31 Z', '#70b47c', '#478e68', 1.1);
            path('M61 39 Q72 30 82 32 Q77 44 62 44 Z', '#74ba80', '#478e68', 1.1);
            path('M59 52 Q45 48 46 39 Q56 40 60 49 Z', '#84c581', '#478e68', 1.1);
            path('M61 63 Q74 56 80 60 Q72 71 61 67 Z', '#78b979', '#478e68', 1.1);
            break;
        default:
            break;
    }

    const styleAnchors = [[82, 34], [68, 35], [60, 55], [60, 38], [60, 30], [60, 67], [60, 19], [60, 43], [60, 64], [60, 51], [60, 62], [60, 15], [60, 29], [60, 34], [60, 18], [60, 45], [60, 33], [60, 45], [81, 53], [60, 40], [60, 33], [60, 39], [60, 36], [60, 36], [60, 33], [60, 15], [60, 36], [60, 26], [60, 48], [60, 28], [60, 28], [60, 38], [60, 15], [59, 39], [60, 25]];
    const anchor = styleAnchors[item.typeIndex];
    if (anchor) {
        const [x, y] = anchor;
        switch (item.styleIndex) {
            case 0: // Romántico: un pequeño corazón bordado.
                path('M' + x + ' ' + (y + 4) + ' C' + (x - 1) + ' ' + (y + 2) + ' ' + (x - 5) + ' ' + y + ' ' + (x - 4) + ' ' + (y - 2) + ' C' + (x - 3) + ' ' + (y - 4) + ' ' + x + ' ' + (y - 3) + ' ' + x + ' ' + (y - 1) + ' C' + x + ' ' + (y - 3) + ' ' + (x + 3) + ' ' + (y - 4) + ' ' + (x + 4) + ' ' + (y - 2) + ' C' + (x + 5) + ' ' + y + ' ' + (x + 1) + ' ' + (y + 2) + ' ' + x + ' ' + (y + 4) + ' Z', trim, 'none', 0);
                break;
            case 1: // Campestre: una ramita con hojas.
                line(x, y + 5, x, y - 5, trim, 1.2);
                path('M' + x + ' ' + y + ' Q' + (x - 7) + ' ' + (y - 1) + ' ' + (x - 5) + ' ' + (y - 5) + ' Q' + (x - 1) + ' ' + (y - 5) + ' ' + x + ' ' + y + ' Z', soft, trim, .8);
                path('M' + x + ' ' + (y + 2) + ' Q' + (x + 7) + ' ' + (y + 1) + ' ' + (x + 5) + ' ' + (y - 3) + ' Q' + (x + 1) + ' ' + (y - 3) + ' ' + x + ' ' + (y + 2) + ' Z', light, trim, .8);
                break;
            case 2: // Japonés: sol naciente.
                ellipse(x, y - 1, 3.4, 3.4, soft, trim, 1);
                [-6, -3, 0, 3, 6].forEach(offset => line(x + offset, y - 7, x + offset, y - 5, trim, 1));
                break;
            case 3: // Minimalista: líneas limpias.
                line(x - 5, y - 2, x + 5, y - 2, trim, 1.4);
                line(x - 3, y + 2, x + 3, y + 2, light, 1.4);
                break;
            case 4: // Bohemio: zigzag tejido.
                path('M' + (x - 6) + ' ' + (y - 3) + ' L' + (x - 2) + ' ' + (y + 2) + ' L' + x + ' ' + (y - 3) + ' L' + (x + 2) + ' ' + (y + 2) + ' L' + (x + 6) + ' ' + (y - 3), 'none', trim, 1.3);
                line(x - 5, y + 5, x + 5, y + 5, light, .9);
                break;
            case 5: // Vintage: medallón con doble borde.
                ellipse(x, y, 5, 5, 'none', trim, 1.2);
                ellipse(x, y, 2.2, 2.2, soft, trim, .9);
                break;
            case 6: // Moderno: acento geométrico.
                path('M' + (x - 5) + ' ' + (y + 4) + ' L' + (x - 1) + ' ' + (y - 4) + ' L' + (x + 5) + ' ' + (y - 4), 'none', trim, 1.6);
                line(x - 1, y + 2, x + 5, y + 2, light, 1.3);
                break;
            case 7: // Costero: dos olas.
                path('M' + (x - 6) + ' ' + (y - 2) + ' Q' + (x - 3) + ' ' + (y - 5) + ' ' + x + ' ' + (y - 2) + ' T' + (x + 6) + ' ' + (y - 2), 'none', light, 1.3);
                path('M' + (x - 6) + ' ' + (y + 3) + ' Q' + (x - 3) + ' ' + y + ' ' + x + ' ' + (y + 3) + ' T' + (x + 6) + ' ' + (y + 3), 'none', trim, 1.3);
                break;
            case 8: // Floral: flor de cuatro pétalos.
                ellipse(x, y - 3, 1.8, 2.3, soft, trim, .7);
                ellipse(x + 3, y, 2.3, 1.8, soft, trim, .7);
                ellipse(x, y + 3, 1.8, 2.3, soft, trim, .7);
                ellipse(x - 3, y, 2.3, 1.8, soft, trim, .7);
                ellipse(x, y, 1.4, 1.4, trim, 'none', 0);
                break;
            case 9: // Nórdico: rombo sencillo.
                path('M' + x + ' ' + (y - 5) + ' L' + (x + 4) + ' ' + y + ' L' + x + ' ' + (y + 5) + ' L' + (x - 4) + ' ' + y + ' Z', soft, trim, 1);
                break;
            case 10: // Art déco: abanico de líneas doradas.
                [-5, -2, 2, 5].forEach(offset => line(x, y + 4, x + offset, y - 5, trim, 1));
                path('M' + (x - 6) + ' ' + (y + 5) + ' Q' + x + ' ' + (y + 2) + ' ' + (x + 6) + ' ' + (y + 5), 'none', trim, 1.2);
                break;
            case 11: // Mágico: estrella brillante.
                path('M' + x + ' ' + (y - 6) + ' L' + (x + 1.8) + ' ' + (y - 1.8) + ' L' + (x + 6) + ' ' + y + ' L' + (x + 1.8) + ' ' + (y + 1.8) + ' L' + x + ' ' + (y + 6) + ' L' + (x - 1.8) + ' ' + (y + 1.8) + ' L' + (x - 6) + ' ' + y + ' L' + (x - 1.8) + ' ' + (y - 1.8) + ' Z', soft, trim, 1);
                break;
            case 12: // Mediterráneo: azulejito pintado.
                rect(x - 5, y - 5, 10, 10, 1, 'none', trim, 1);
                path('M' + x + ' ' + (y - 3) + ' Q' + (x + 4) + ' ' + y + ' ' + x + ' ' + (y + 3) + ' Q' + (x - 4) + ' ' + y + ' ' + x + ' ' + (y - 3) + ' Z', soft, trim, .8);
                break;
            case 13: // Industrial: remaches metálicos.
                [-5, 0, 5].forEach(offset => ellipse(x + offset, y, 1.4, 1.4, trim, deep, .5));
                break;
            case 14: // Palaciego: pequeño emblema real.
                path('M' + (x - 6) + ' ' + (y - 3) + ' L' + (x - 4) + ' ' + (y + 4) + ' L' + (x + 4) + ' ' + (y + 4) + ' L' + (x + 6) + ' ' + (y - 3) + ' L' + (x + 2) + ' ' + y + ' L' + x + ' ' + (y - 4) + ' L' + (x - 2) + ' ' + y + ' Z', soft, trim, 1);
                break;
            default: // De ensueño: luna y destellos.
                path('M' + (x + 3) + ' ' + (y - 5) + ' Q' + (x - 2) + ' ' + y + ' ' + (x + 3) + ' ' + (y + 5) + ' Q' + (x - 5) + ' ' + (y + 4) + ' ' + (x - 5) + ' ' + y + ' Q' + (x - 4) + ' ' + (y - 5) + ' ' + (x + 3) + ' ' + (y - 5) + ' Z', soft, trim, .9);
                line(x + 5, y - 5, x + 5, y - 2, trim, 1);
                line(x + 3.5, y - 3.5, x + 6.5, y - 3.5, trim, 1);
                break;
        }
    }

    if (item.materialIndex === 0 && [0, 1, 8, 9].includes(item.typeIndex)) {
        path('M34 69 Q60 75 86 69', 'none', light, 1, { 'stroke-dasharray': '2 2', opacity: '.9' });
    } else if (item.materialIndex === 1 && [0, 1, 3, 6, 7, 11].includes(item.typeIndex)) {
        path('M31 73 Q48 70 64 73 M69 73 Q78 70 88 73', 'none', '#f0d5a2', 1, { opacity: '.62' });
    } else if (item.materialIndex === 2 && [0, 1, 8, 9].includes(item.typeIndex)) {
        path('M27 31 Q31 27 36 28', 'none', '#fff9f4', 1.5, { opacity: '.8' });
    }

    if ([0, 1, 2, 3, 4, 9, 10, 11].includes(item.typeIndex) && item.materialIndex === 3) {
        path('M18 76 Q60 84 102 76', 'none', trim, 1.4, { opacity: '.85' });
    }
    return svg;
}

function houseStoreGroup(roomKey) {
    if (roomKey === 'jardin') return 'Jardín';
    if (roomKey === 'cocina') return 'Cocina';
    return 'Sala';
}

function renderHouseSearchResults(floorKey, roomKey, resultBox, queryText, luxuryUnlocked, category = 'Todo') {
    const query = houseNormalize(queryText);
    const selected = houseRoomItems(floorKey, roomKey);
    const roomGroup = houseStoreGroup(roomKey);
    let matches = houseDecorationCatalog.filter(item => {
        if (item.specialId && (item.group !== roomGroup || !storeOwns('decor:' + item.specialId))) return false;
        if (category === 'De la tienda' && !item.specialId) return false;
        if (selected.includes(item.id)) return false;
        return (!query || houseNormalize(item.label).includes(query)) && (category === 'Todo' || category === 'De la tienda' || item.group === category);
    });
    if (query && category !== 'De la tienda') {
        matches = matches.slice(0, 18);
    } else if (category !== 'De la tienda') {
        const specialTypes = matches.filter(item => item.specialId).map(item => item.typeIndex);
        const typeOrder = category === 'Todo'
            ? specialTypes.concat(houseFeaturedTypeOrder)
            : specialTypes.concat(houseDecorTypes.map((_, index) => index).filter(index => houseDecorGroups[index] === category));
        matches = typeOrder.map(typeIndex => {
            const favorite = matches.find(item => item.typeIndex === typeIndex && item.styleIndex === 6 && item.colorIndex === ((typeIndex * 3) % 16) && item.materialIndex === 0);
            return favorite || matches.find(item => item.typeIndex === typeIndex && item.materialIndex < 3) || matches.find(item => item.typeIndex === typeIndex);
        }).filter(Boolean).slice(0, 12);
    }
    resultBox.replaceChildren();
    if (!matches.length) {
        const empty = document.createElement('p');
        empty.className = 'house-search-empty';
        empty.textContent = category === 'De la tienda' && !query ? 'Aquí aparecerán las compras disponibles para colocar en esta habitación.' : 'No encontramos decoraciones con ese nombre.';
        resultBox.append(empty);
        return;
    }
    matches.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'house-decoration-choice' + (item.luxury ? ' is-luxury' : '');
        button.style.setProperty('--decor-color', item.colorHex);
        button.disabled = houseSaving || (item.luxury && !luxuryUnlocked);
        button.title = item.luxury && !luxuryUnlocked ? 'Desbloqueen el lujo con una meta compartida' : 'Colocar esta decoración';
        const icon = document.createElement('span');
        icon.className = 'house-decoration-icon';
        icon.style.setProperty('--decor-color', item.colorHex);
        icon.append(createHouseDecorationArtwork(item, 'house-art-svg house-catalog-art'));
        if (item.luxury && !luxuryUnlocked) {
            const lock = document.createElement('span');
            lock.className = 'house-decoration-lock';
            lock.textContent = '🔒';
            icon.append(lock);
        }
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

function houseSharedList(kind) {
    const content = virtualHouse && virtualHouse.decorations && virtualHouse.decorations.__sharedContent;
    return content && Array.isArray(content[kind]) ? content[kind] : [];
}

async function saveHouseSharedList(kind, entries, successMessage) {
    if (!virtualHouse || houseSaving) return;
    const decorations = JSON.parse(JSON.stringify(virtualHouse.decorations || {}));
    const sharedContent = Object.assign({ dreams: [], meals: [] }, decorations.__sharedContent || {});
    sharedContent[kind] = entries;
    decorations.__sharedContent = sharedContent;
    await saveVirtualHouse({ decorations }, successMessage);
}

function createHouseSharedList(kind, headingText, introText, titlePlaceholder, textPlaceholder) {
    const panel = document.createElement('section');
    panel.className = 'house-story-card';
    const heading = document.createElement('h4');
    heading.textContent = headingText;
    const intro = document.createElement('p');
    intro.className = 'house-story-intro';
    intro.textContent = introText;
    const form = document.createElement('form');
    form.className = 'house-story-form';
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.maxLength = 100;
    titleInput.placeholder = titlePlaceholder;
    titleInput.required = true;
    titleInput.setAttribute('aria-label', titlePlaceholder);
    const contentInput = document.createElement('textarea');
    contentInput.rows = 3;
    contentInput.maxLength = 1500;
    contentInput.placeholder = textPlaceholder;
    contentInput.setAttribute('aria-label', textPlaceholder);
    const submit = document.createElement('button');
    submit.className = 'memory-action-btn';
    submit.type = 'submit';
    submit.textContent = 'Guardar aquí ♡';
    const cancel = document.createElement('button');
    cancel.className = 'memory-action-btn house-story-cancel';
    cancel.type = 'button';
    cancel.textContent = 'Cancelar';
    cancel.hidden = true;
    let editingId = null;
    cancel.addEventListener('click', () => {
        editingId = null;
        form.reset();
        submit.textContent = 'Guardar aquí ♡';
        cancel.hidden = true;
    });
    const list = document.createElement('div');
    list.className = 'house-story-list';
    form.append(titleInput, contentInput, submit, cancel);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const entries = houseSharedList(kind).slice();
        const title = titleInput.value.trim();
        const content = contentInput.value.trim();
        if (!title) return;
        if (editingId) {
            const index = entries.findIndex(entry => entry.id === editingId);
            if (index >= 0) entries[index] = Object.assign({}, entries[index], { title, content });
        } else {
            entries.unshift({ id: crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2), title, content, created_at: new Date().toISOString() });
        }
        editingId = null;
        form.reset();
        submit.textContent = 'Guardar aquí ♡';
        cancel.hidden = true;
        await saveHouseSharedList(kind, entries, 'Quedó guardado en su casa compartida 🤍');
    });
    panel.append(heading, intro, form, list);
    houseSharedList(kind).forEach(entry => {
        const card = document.createElement('article');
        card.className = 'house-story-entry';
        const title = document.createElement('h5');
        title.textContent = entry.title || headingText;
        const text = document.createElement('p');
        text.textContent = entry.content || '';
        const actions = document.createElement('div');
        actions.className = 'house-story-actions';
        const edit = document.createElement('button');
        edit.className = 'memory-action-btn';
        edit.type = 'button';
        edit.textContent = 'Editar ✎';
        edit.addEventListener('click', () => {
            editingId = entry.id;
            titleInput.value = entry.title || '';
            contentInput.value = entry.content || '';
            submit.textContent = 'Guardar cambios';
            cancel.hidden = false;
            titleInput.focus();
        });
        const remove = document.createElement('button');
        remove.className = 'memory-action-btn danger';
        remove.type = 'button';
        remove.textContent = 'Borrar ×';
        remove.addEventListener('click', async () => {
            await saveHouseSharedList(kind, houseSharedList(kind).filter(item => item.id !== entry.id), 'El recuerdo se quitó de su casa.');
        });
        actions.append(edit, remove);
        card.append(title);
        if (text.textContent) card.append(text);
        card.append(actions);
        list.append(card);
    });
    if (!list.childElementCount) {
        const empty = document.createElement('p');
        empty.className = 'house-story-empty';
        empty.textContent = kind === 'dreams' ? 'Aquí guardarán sus planes para el futuro ✨' : 'Aquí irán sus comidas y citas favoritas 🍓';
        list.append(empty);
    }
    return panel;
}

function houseOpenTab(tabId) {
    const button = document.querySelector('.tab-btn[aria-controls="' + tabId + '"]');
    if (button) openTab({ currentTarget: button }, tabId);
    const panel = document.getElementById(tabId);
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function createHouseRoomStoryPanel(roomKey) {
    const panel = document.createElement('section');
    panel.className = 'house-room-story';
    const addLink = (label, tabId) => {
        const button = document.createElement('button');
        button.className = 'memory-action-btn';
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', () => houseOpenTab(tabId));
        return button;
    };
    if (roomKey === 'recuerdos') {
        const title = document.createElement('h4');
        title.textContent = 'Su álbum de momentos 📸';
        const copy = document.createElement('p');
        copy.className = 'house-story-intro';
        copy.textContent = galleryItems.length ? 'Un vistazo a sus instantes guardados. Pulsen para ver el álbum completo o agregar otro recuerdo.' : 'La habitación espera su primera foto o video; cada instante especial merece un lugar.';
        const preview = document.createElement('div');
        preview.className = 'house-gallery-preview';
        galleryItems.slice(0, 3).forEach(item => {
            const card = document.createElement('article');
            card.className = 'house-gallery-thumb';
            const media = renderGalleryMedia(item, 'house-gallery-media');
            if (media) card.append(media);
            const caption = document.createElement('strong');
            caption.textContent = item.title || 'Un momento nuestro';
            card.append(caption);
            preview.append(card);
        });
        panel.append(title, copy, preview, addLink('Entrar al álbum compartido →', 'tab7'));
    } else if (roomKey === 'sala') {
        const title = document.createElement('h4');
        title.textContent = 'Frases que hacen hogar 💌';
        const messages = sharedMemories.filter(item => ['diary', 'dedication'].includes(item.kind)).slice(0, 4);
        panel.append(title);
        if (!messages.length) {
            const empty = document.createElement('p');
            empty.className = 'house-story-empty';
            empty.textContent = 'Cuando escriban algo bonito en el diario o una dedicatoria, aparecerá aquí.';
            panel.append(empty);
        }
        messages.forEach(memory => {
            const note = document.createElement('blockquote');
            note.className = 'house-quote';
            note.textContent = (memory.title ? memory.title + ' · ' : '') + (memory.content || 'Un recuerdo suyo');
            panel.append(note);
        });
        panel.append(addLink('Abrir nuestro diario →', 'tab6'), addLink('Leer dedicatorias →', 'tab3'));
    } else if (roomKey === 'suenos') {
        panel.append(createHouseSharedList('dreams', 'Planes para dos ✨', 'Viajes, metas, citas soñadas y todas las cosas que quieren vivir juntos.', '¿Qué sueño quieren guardar?', 'Cuéntense cómo imaginan ese plan…'));
    } else if (roomKey === 'cocina') {
        panel.append(createHouseSharedList('meals', 'Menú de nuestro amor 🍓', 'Guarden comidas favoritas, recetas por probar o una cita alrededor de la mesa.', 'Nombre de la comida o cita', 'Ingredientes, lugar o cómo quieren vivirlo…'));
    } else if (roomKey === 'secreto') {
        const title = document.createElement('h4');
        title.textContent = virtualHouse && virtualHouse.riddle_solved ? 'Sorpresa para ustedes 🤍' : 'Un secreto espera detrás de la puerta 🔐';
        const message = document.createElement('p');
        message.className = virtualHouse && virtualHouse.riddle_solved ? 'house-secret-message' : 'house-story-intro';
        message.textContent = virtualHouse && virtualHouse.riddle_solved
            ? 'Si pudiera elegir cualquier lugar del mundo, volvería a elegir estar contigo. Esta casita existe porque cada sueño suyo merece un lugar donde crecer. Siempre juntos, incluso cuando todavía falta un abrazo. ♡'
            : 'Resuelvan el acertijo de la casa para descubrir la sorpresa que está guardada aquí.';
        panel.append(title, message);
        if (!virtualHouse || !virtualHouse.riddle_solved) {
            const riddleLink = document.createElement('button');
            riddleLink.className = 'memory-action-btn';
            riddleLink.type = 'button';
            riddleLink.textContent = 'Ir al acertijo 🧩';
            riddleLink.addEventListener('click', () => {
                if (houseRiddleForm) houseRiddleForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
                const answer = document.getElementById('house-riddle-answer');
                if (answer) answer.focus({ preventScroll: true });
            });
            panel.append(riddleLink);
        }
    } else if (roomKey === 'jardin') {
        const title = document.createElement('h4');
        title.textContent = 'Su jardín de recuerdos 🌷';
        const copy = document.createElement('p');
        copy.className = 'house-story-intro';
        const visibleCount = gardenFlowers.filter(flower => !flower.removed_at).length;
        copy.textContent = visibleCount + (visibleCount === 1 ? ' flor crece' : ' flores crecen') + ' aquí gracias a las historias de su diario.';
        panel.append(title, copy, addLink('Entrar al jardín →', 'tab9'));
    } else if (roomKey === 'observatorio') {
        const title = document.createElement('h4');
        title.textContent = 'Una cuenta atrás para volver a verse ⏳';
        const copy = document.createElement('p');
        copy.className = 'house-story-intro';
        copy.textContent = 'Miren el cielo juntos y sueñen con el próximo abrazo.';
        panel.append(title, copy, addLink('Ver su reencuentro →', 'tab4'));
    }
    return panel;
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
            const roomId = floor.key + ':' + roomKey;
            const roomIsOpen = houseOpenRooms.has(roomId);
            const room = document.createElement('article');
            room.className = 'house-room' + (roomIsOpen ? ' is-open' : '');
            room.dataset.roomId = roomId;
            const roomHeading = document.createElement('div');
            roomHeading.className = 'house-room-heading';
            const roomTitle = document.createElement('h4');
            roomTitle.textContent = roomName;
            const roomCount = document.createElement('span');
            roomCount.className = 'house-room-count';
            roomCount.textContent = houseRoomItems(floor.key, roomKey).length + ' colocadas';
            const enterButton = document.createElement('button');
            enterButton.className = 'house-room-enter';
            enterButton.type = 'button';
            enterButton.setAttribute('aria-expanded', String(roomIsOpen));
            enterButton.textContent = roomIsOpen ? 'Salir de la habitación ↑' : 'Entrar ↗';
            enterButton.addEventListener('click', () => {
                if (roomIsOpen) houseOpenRooms.delete(roomId);
                else {
                    houseOpenRooms.clear();
                    houseOpenRooms.add(roomId);
                }
                renderVirtualHouse();
                window.requestAnimationFrame(() => {
                    const target = document.querySelector('[data-room-id="' + roomId + '"]');
                    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                });
            });
            const titleWrap = document.createElement('div');
            titleWrap.className = 'house-room-title-wrap';
            titleWrap.append(roomTitle, roomCount);
            roomHeading.append(titleWrap, enterButton);
            const scene = document.createElement('div');
            scene.className = 'house-room-scene';
            scene.setAttribute('aria-label', 'Vista de ' + roomName);
            const sceneEmpty = document.createElement('span');
            sceneEmpty.className = 'house-room-empty';
            sceneEmpty.textContent = 'Lista para sus ideas ♡';
            const sceneItems = document.createElement('div');
            sceneItems.className = 'house-room-scene-items';
            if (roomIsOpen) sceneItems.classList.add('is-editable');
            const selectedDecorations = houseRoomItems(floor.key, roomKey);
            const visibleSceneItems = selectedDecorations;
            visibleSceneItems.forEach((id, index) => {
                const decor = houseDecorationCatalog.find(item => item.id === id);
                if (!decor) return;
                const object = document.createElement('div');
                object.className = 'house-scene-object';
                object.dataset.typeIndex = String(decor.typeIndex);
                object.dataset.decorationId = id;
                object.title = roomIsOpen ? decor.label + ' · arrastra para mover' : decor.label;
                object.setAttribute('role', roomIsOpen ? 'button' : 'img');
                object.setAttribute('aria-label', decor.label + (roomIsOpen ? ', mantén y arrastra para mover' : ''));
                object.tabIndex = roomIsOpen ? 0 : -1;
                object.append(createHouseDecorationArtwork(decor, 'house-art-svg house-scene-art'));
                const scale = houseSceneScales[decor.typeIndex] || [1, 1];
                const columns = houseSceneColumns(selectedDecorations.length);
                const rows = Math.max(1, Math.ceil(selectedDecorations.length / columns));
                const position = houseDecorationPosition(floor.key, roomKey, id, index, selectedDecorations.length);
                object.style.left = position.x + '%';
                object.style.top = position.y + '%';
                object.style.zIndex = String(Math.round(position.y));
                object.style.width = Math.min(36, scale[0] * (72 / columns)) + '%';
                object.style.height = Math.min(88, scale[1] * (76 / rows)) + '%';
                sceneItems.append(object);
            });
            if (roomIsOpen) {
                let dragged = null;
                sceneItems.addEventListener('pointerdown', event => {
                    const object = event.target.closest('.house-scene-object');
                    if (!object || houseSaving) return;
                    event.preventDefault();
                    dragged = { object, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
                    sceneItems.setPointerCapture(event.pointerId);
                    object.classList.add('is-dragging');
                });
                sceneItems.addEventListener('pointermove', event => {
                    if (!dragged || dragged.pointerId !== event.pointerId) return;
                    const rect = sceneItems.getBoundingClientRect();
                    const x = Math.max(15, Math.min(85, ((event.clientX - rect.left) / rect.width) * 100));
                    const y = Math.max(8, Math.min(92, ((event.clientY - rect.top) / rect.height) * 100));
                    if (Math.abs(event.clientX - dragged.startX) + Math.abs(event.clientY - dragged.startY) > 3) dragged.moved = true;
                    dragged.object.style.left = x + '%';
                    dragged.object.style.top = y + '%';
                    dragged.object.style.zIndex = String(Math.round(y));
                });
                const finishDecorationDrag = event => {
                    if (!dragged || (event && dragged.pointerId !== event.pointerId)) return;
                    const current = dragged;
                    dragged = null;
                    current.object.classList.remove('is-dragging');
                    if (!current.moved) return;
                    const position = {
                        x: Math.max(15, Math.min(85, parseFloat(current.object.style.left) || 50)),
                        y: Math.max(8, Math.min(92, parseFloat(current.object.style.top) || 50))
                    };
                    saveHouseDecorationPosition(floor.key, roomKey, current.object.dataset.decorationId, position);
                };
                sceneItems.addEventListener('pointerup', finishDecorationDrag);
                sceneItems.addEventListener('pointercancel', finishDecorationDrag);
                sceneItems.querySelectorAll('.house-scene-object').forEach(object => {
                    object.addEventListener('keydown', event => {
                        const delta = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[event.key];
                        if (!delta) return;
                        event.preventDefault();
                        const current = houseDecorationPosition(floor.key, roomKey, object.dataset.decorationId, visibleSceneItems.indexOf(object.dataset.decorationId), visibleSceneItems.length);
                        const position = { x: Math.max(15, Math.min(85, current.x + delta[0])), y: Math.max(8, Math.min(92, current.y + delta[1])) };
                        object.style.left = position.x + '%';
                        object.style.top = position.y + '%';
                        object.style.zIndex = String(Math.round(position.y));
                        saveHouseDecorationPosition(floor.key, roomKey, object.dataset.decorationId, position);
                    });
                });
            }
            sceneEmpty.hidden = selectedDecorations.length > 0;
            scene.append(sceneEmpty, sceneItems);
            const interior = document.createElement('div');
            interior.className = 'house-room-interior';
            interior.hidden = !roomIsOpen;
            if (roomIsOpen) {
                const dragHint = document.createElement('p');
                dragHint.className = 'house-room-drag-hint';
                dragHint.textContent = 'Mantén y arrastra cada objeto por la habitación; con flechas también puedes acomodarlo. 🪑';
                interior.append(dragHint);
            }
            const storyPanel = createHouseRoomStoryPanel(roomKey);
            if (storyPanel.childElementCount) interior.append(storyPanel);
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
                chip.setAttribute('aria-label', 'Quitar ' + decor.label);
                const thumbnail = document.createElement('span');
                thumbnail.className = 'house-placed-thumb';
                thumbnail.append(createHouseDecorationArtwork(decor, 'house-art-svg house-chip-art'));
                const itemLabel = document.createElement('span');
                itemLabel.className = 'house-placed-label';
                itemLabel.textContent = decor.label;
                const removeMark = document.createElement('span');
                removeMark.className = 'house-placed-remove';
                removeMark.textContent = '×';
                chip.append(thumbnail, itemLabel, removeMark);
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
            const categoryKey = roomId;
            const filters = document.createElement('div');
            filters.className = 'house-category-filters';
            filters.setAttribute('role', 'group');
            filters.setAttribute('aria-label', 'Categorías de decoración');
            const currentCategory = houseSearchCategory.get(categoryKey) || 'Todo';
            houseDecorCategories.forEach(category => {
                const filter = document.createElement('button');
                filter.type = 'button';
                filter.className = 'house-category-chip' + (category === currentCategory ? ' is-active' : '');
                filter.setAttribute('aria-pressed', String(category === currentCategory));
                filter.textContent = category;
                filter.addEventListener('click', () => {
                    houseSearchCategory.set(categoryKey, category);
                    filters.querySelectorAll('.house-category-chip').forEach(button => {
                        const selected = button.textContent === category;
                        button.classList.toggle('is-active', selected);
                        button.setAttribute('aria-pressed', String(selected));
                    });
                    renderHouseSearchResults(floor.key, roomKey, results, search.value, luxuryUnlocked, category);
                });
                filters.append(filter);
            });
            search.addEventListener('input', () => {
                houseSearchText.set(floor.key + ':' + roomKey, search.value);
                renderHouseSearchResults(floor.key, roomKey, results, search.value, luxuryUnlocked, houseSearchCategory.get(categoryKey) || 'Todo');
            });
            interior.append(placed, searchLabel, search, filters, results);
            room.append(roomHeading, scene, interior);
            if (roomIsOpen) renderHouseSearchResults(floor.key, roomKey, results, search.value, luxuryUnlocked, currentCategory);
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
    if (decorationId.startsWith('special:')) {
        const item = storeProducts.find(product => product.category === 'decor' && 'special:' + product.decorId === decorationId);
        if (!item || !storeOwns(item.id) || item.group !== houseStoreGroup(roomKey)) {
            setStatus(houseStatus, 'Primero desbloqueen esta decoración en la tienda.');
            return;
        }
    }
    await saveVirtualHouse({ decorations }, '¡Qué bonito! La decoración quedó guardada en su casa compartida 🏡');
}

async function saveHouseDecorationPosition(floorKey, roomKey, decorationId, position) {
    if (!virtualHouse || houseSaving) return;
    const decorations = JSON.parse(JSON.stringify(virtualHouse.decorations || {}));
    decorations.__positions = decorations.__positions || {};
    decorations.__positions[houseDecorationPositionKey(floorKey, roomKey, decorationId)] = {
        x: Math.round(position.x * 10) / 10,
        y: Math.round(position.y * 10) / 10
    };
    await saveVirtualHouse({ decorations }, 'La decoración quedó acomodada en su lugar favorito. 🏡');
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
            setStatus(houseRiddleStatus, 'El acertijo ya quedó resuelto: el lujo y su habitación secreta siguen abiertos ✨');
            return;
        }
        const accepted = houseRiddle.answers.map(normalizeRiddleAnswer);
        if (!accepted.includes(answer)) {
            setStatus(houseRiddleStatus, 'Todavía no es esa respuesta. ¡Pueden volver a intentarlo! 🧩');
            return;
        }
        input.value = '';
        await saveVirtualHouse({ riddle_solved: true }, '¡Lo resolvieron! La habitación secreta y el lujo ya están abiertos 🔐✨');
        setStatus(houseRiddleStatus, '¡Correcto! Entren al tercer piso y descubran su sorpresa 🤍');
    });
}

document.querySelectorAll('[data-house-door]').forEach(button => {
    button.addEventListener('click', () => {
        const roomId = button.dataset.houseDoor;
        const [floorKey, roomKey] = roomId.split(':');
        const floor = houseFloorRooms.find(item => item.key === floorKey);
        if (!floor) return;
        if (!houseFloorUnlocked(floor.floor)) {
            setStatus(houseStatus, floor.floor === 2
                ? 'Terminen de decorar la planta baja para abrir las puertas del segundo piso. 🪜'
                : 'El tercer piso se abrirá cuando decoren los dos pisos de abajo. 🪜');
            const section = document.querySelector('.house-floor[data-floor="' + floor.floor + '"]');
            if (section) section.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }
        if (roomKey === 'secreto' && (!virtualHouse || !virtualHouse.riddle_solved)) {
            setStatus(houseStatus, 'La puerta secreta se abrirá al resolver el acertijo de hoy. 🔐');
            if (houseRiddleForm) houseRiddleForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        houseOpenRooms.clear();
        houseOpenRooms.add(roomId);
        renderVirtualHouse();
        window.requestAnimationFrame(() => {
            const room = document.querySelector('[data-room-id="' + roomId + '"]');
            if (room) room.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    });
});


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
        if (houseRiddleStatus && virtualHouse.riddle_solved) setStatus(houseRiddleStatus, 'El acertijo ya está resuelto; la habitación secreta y la decoración de lujo permanecen disponibles ✨');
        setStatus(houseStatus, 'Sus habitaciones y decoraciones se comparten entre todos los visitantes.');
        if (!housePanelHasFocus()) renderVirtualHouse();
        checkHouseMilestones();
    } catch (error) {
        setStatus(houseStatus, (error.message || 'No se pudo cargar la casa virtual.') + ' Ejecuta supabase/add-virtual-garden-house.sql en Supabase > SQL Editor.');
    }
}

const storeStatus = document.getElementById('store-status');
const storeCoinsDisplay = document.getElementById('store-coins');
const storeProductsContainer = document.getElementById('store-products');
const storeInventoryContainer = document.getElementById('store-inventory');
const storeInventoryCount = document.getElementById('store-inventory-count');
const petAccessoryInventory = document.getElementById('pet-accessory-inventory');
const petAccessoryCount = document.getElementById('pet-accessory-count');
let storeBusy = false;
let petAccessoryBusy = false;

function storeOwns(itemId) {
    return Boolean(sharedStore && Array.isArray(sharedStore.items) && sharedStore.items.includes(itemId));
}

function renderPetAccessoryInventory() {
    if (!petAccessoryInventory) return;
    petAccessoryInventory.replaceChildren();
    const ownedAccessories = storeProducts.filter(product => product.category === 'accessory' && storeOwns(product.id));
    const currentAccessoryId = sharedPet && sharedPet.accessory && sharedPet.accessory !== 'none' ? 'accessory:' + sharedPet.accessory : '';
    const currentProduct = storeProducts.find(product => product.id === currentAccessoryId);
    const inventory = ownedAccessories.slice();
    if (currentProduct && !inventory.some(product => product.id === currentProduct.id)) inventory.unshift(currentProduct);
    if (petAccessoryCount) petAccessoryCount.textContent = inventory.length + (inventory.length === 1 ? ' accesorio' : ' accesorios');

    if (!sharedStore) {
        const loading = document.createElement('p');
        loading.className = 'pet-accessory-empty';
        loading.textContent = 'Cargando su colección compartida…';
        petAccessoryInventory.append(loading);
        return;
    }
    if (!inventory.length) {
        const empty = document.createElement('p');
        empty.className = 'pet-accessory-empty';
        empty.textContent = 'Todavía no tienen accesorios desbloqueados. Pueden conseguirlos en la tienda 🛍️';
        petAccessoryInventory.append(empty);
        return;
    }

    inventory.forEach(product => {
        const equipped = Boolean(sharedPet && sharedPet.accessory === product.id.slice('accessory:'.length));
        const card = document.createElement('article');
        card.className = 'pet-owned-accessory' + (equipped ? ' is-equipped' : '');
        const icon = document.createElement('span');
        icon.className = 'pet-owned-accessory-icon';
        icon.textContent = product.icon;
        icon.setAttribute('aria-hidden', 'true');
        const copy = document.createElement('div');
        copy.className = 'pet-owned-accessory-copy';
        const title = document.createElement('strong');
        title.textContent = product.title;
        const state = document.createElement('span');
        state.textContent = equipped ? String(sharedPet.name || 'Nube') + ' lo lleva puesto 🤍' : 'Desbloqueado para los dos';
        copy.append(title, state);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pet-accessory-action' + (equipped ? ' is-equipped' : '');
        button.dataset.petAccessory = product.id;
        button.dataset.petAccessoryAction = equipped ? 'remove' : 'equip';
        button.setAttribute('aria-pressed', String(equipped));
        button.textContent = equipped ? 'Quitárselo ↶' : 'Ponerle ✨';
        button.disabled = !sharedPet || !supabaseReady || petAccessoryBusy || (!equipped && !storeOwns(product.id));
        card.append(icon, copy, button);
        petAccessoryInventory.append(card);
    });
}

if (petAccessoryInventory) {
    petAccessoryInventory.addEventListener('click', async event => {
        const button = event.target.closest('[data-pet-accessory]');
        if (!button || petAccessoryBusy || !sharedPet || !supabaseReady) return;
        const product = storeProducts.find(item => item.id === button.dataset.petAccessory);
        if (!product || product.category !== 'accessory') return;
        const action = button.dataset.petAccessoryAction;
        if (action !== 'remove' && !storeOwns(product.id)) return;
        petAccessoryBusy = true;
        renderPetAccessoryInventory();
        try {
            await savePetChanges(
                { accessory: action === 'remove' ? 'none' : product.id.slice('accessory:'.length) },
                action === 'remove' ? 'Nube ya está sin accesorio; pueden elegir otro cuando quieran 🤍' : '¡Nube ya lleva ' + product.title.toLowerCase() + '! Pueden cambiarlo cuando quieran ✨'
            );
        } catch (error) {
            setStatus(petStatus, error.message || 'No se pudo cambiar el accesorio.');
        } finally {
            petAccessoryBusy = false;
            renderPetAccessoryInventory();
            renderStore();
        }
    });
}

function storeProductIsPlaced(product) {
    if (!virtualHouse || !product.decorId) return false;
    return houseFloorRooms.some(floor => floor.rooms.some(([roomKey]) => houseRoomItems(floor.key, roomKey).includes('special:' + product.decorId)));
}

// Se reutilizan las miniaturas al filtrar la tienda y al actualizar el monedero.
const storePetPreviews = new Map();

function storeProductIcon(product) {
    if (storePetPreviews.has(product.id)) return storePetPreviews.get(product.id);
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    if (!product.preview) {
        icon.className = 'store-product-icon';
        icon.textContent = product.icon;
        return icon;
    }

    icon.className = 'pet-figure store-product-preview';
    const value = product.id.split(':')[1];
    const source = document.querySelector('#pet-figure > svg:not(.pet-snow-landscape)');
    const drawing = source.cloneNode(false);
    const layerClass = (product.category === 'outfit' ? 'clothing-' : 'accessory-') + value;
    for (const layer of source.children) {
        if (!layer.matches('.pet-clothing, .pet-accessory, .pet-face-tears') || layer.classList.contains(layerClass)) {
            drawing.append(layer.cloneNode(true));
        }
    }
    icon.append(drawing);
    if (product.category === 'scene') setPetScene(icon, value);
    else icon.dataset[product.category] = value;
    storePetPreviews.set(product.id, icon);
    return icon;
}

function renderStore() {
    if (!storeProductsContainer) return;
    if (storeCoinsDisplay) storeCoinsDisplay.textContent = sharedStore ? String(Math.max(0, Number(sharedStore.coins) || 0)) + ' 🪙' : '—';
    storeProductsContainer.replaceChildren();
    const visibleProducts = storeProducts.filter(product => storeFilter === 'all' || product.category === storeFilter);
    visibleProducts.forEach(product => {
        const owned = product.category !== 'food' && storeOwns(product.id);
        const card = document.createElement('article');
        card.className = 'store-product-card store-product-' + product.category + (owned ? ' is-owned' : '') + (product.free ? ' is-free' : '');
        const top = document.createElement('div');
        top.className = product.preview ? 'store-product-top store-preview-top' : 'store-product-top';
        const icon = storeProductIcon(product);
        const price = document.createElement('span');
        price.className = 'store-price';
        price.textContent = product.free ? 'Gratis ♡' : product.price + ' 🪙';
        top.append(icon, price);
        const title = document.createElement('h3');
        title.textContent = product.title;
        const description = document.createElement('p');
        description.textContent = product.description;
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'store-product-action' + (!owned ? ' store-purchase-button' : '');
        action.dataset.itemId = product.id;
        const isEquipped = product.category === 'outfit'
            ? Boolean(sharedPet && sharedPet.outfit === product.id.slice('outfit:'.length))
            : product.category === 'accessory'
                ? Boolean(sharedPet && sharedPet.accessory === product.id.slice('accessory:'.length))
                : product.category === 'scene'
                    ? Boolean(sharedPet && sharedPet.scene === product.id.slice('scene:'.length))
                    : false;
        const isPlaced = product.category === 'decor' && storeProductIsPlaced(product);
        if (owned && product.category === 'outfit') {
            action.dataset.storeAction = 'equip-outfit';
            action.textContent = isEquipped ? 'Ya lo lleva puesto ✓' : 'Ponérselo a Nube 🎀';
            action.disabled = storeBusy || isEquipped || !sharedPet;
        } else if (owned && product.category === 'accessory') {
            action.dataset.storeAction = isEquipped ? 'unequip-accessory' : 'equip-accessory';
            action.textContent = isEquipped ? 'Quitar accesorio ↶' : 'Ponerle accesorio ✨';
            action.disabled = storeBusy || !sharedPet;
        } else if (owned && product.category === 'scene') {
            action.dataset.storeAction = 'equip-scene';
            action.textContent = isEquipped ? 'Escenario actual ✓' : 'Usar escenario 🌈';
            action.disabled = storeBusy || isEquipped || !sharedPet;
        } else if (owned && product.category === 'decor') {
            action.dataset.storeAction = 'place-decor';
            action.textContent = isPlaced ? 'Ya está en la casa ✓' : 'Colocar en la casa 🏡';
            action.disabled = storeBusy || isPlaced || !virtualHouse;
        } else {
            action.dataset.storeAction = 'buy';
            action.textContent = product.free
                ? 'Obtener gratis ♡'
                : product.category === 'food'
                    ? 'Comprar una porción 🍖'
                    : product.category === 'scene'
                        ? 'Comprar escenario 🌈'
                        : product.category === 'outfit'
                            ? 'Comprar traje 🎀'
                            : product.category === 'accessory'
                                ? 'Comprar accesorio ✨'
                                : 'Comprar tesoro ✨';
            action.disabled = storeBusy || !sharedStore || Number(sharedStore.coins) < product.price;
        }
        card.append(top, title, description, action);
        storeProductsContainer.append(card);
    });

    document.querySelectorAll('[data-store-filter]').forEach(button => {
        const active = button.dataset.storeFilter === storeFilter;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
    });

    if (storeInventoryContainer) {
        storeInventoryContainer.replaceChildren();
        const inventory = storeProducts.filter(product => product.category !== 'food' && storeOwns(product.id));
        if (storeInventoryCount) storeInventoryCount.textContent = String(inventory.length);
        if (inventory.length) {
            inventory.forEach(product => {
                const treasure = document.createElement('span');
                treasure.className = 'store-inventory-item';
                treasure.textContent = product.icon + ' ' + product.title;
                storeInventoryContainer.append(treasure);
            });
        } else {
            const empty = document.createElement('p');
            empty.className = 'store-inventory-empty';
            empty.textContent = 'Sus tesoros nuevos aparecerán aquí después de su primera compra. 🌷';
            storeInventoryContainer.append(empty);
        }
    }
    renderPetAccessoryInventory();
    renderPetChoices();
}

async function loadSharedStore() {
    if (!supabaseReady) {
        renderStore();
        setStatus(storeStatus, 'Conecta Supabase para compartir sus monedas y compras.');
        return;
    }
    try {
        const rows = await supabaseRequest('/rest/v1/shared_store?select=id,coins,items&id=eq.1&limit=1');
        sharedStore = Array.isArray(rows) ? rows[0] || null : null;
        if (!sharedStore) throw new Error('No se encontró su monedero compartido.');
        setStatus(storeStatus, 'Cada flor regada les suma una moneda compartida. ¡A juntar tesoros! 🌷🪙');
        renderStore();
    } catch (error) {
        renderStore();
        setStatus(storeStatus, (error.message || 'No se pudo abrir la tienda.') + ' Ejecuta supabase/add-shared-store.sql y supabase/add-pet-store-expansion.sql en Supabase > SQL Editor.');
    }
}

async function purchaseStoreItem(product) {
    if (!product || storeBusy || !sharedStore || !supabaseReady) return;
    if (Number(sharedStore.coins) < product.price) {
        setStatus(storeStatus, 'Todavía les faltan ' + (product.price - Number(sharedStore.coins)) + ' moneditas para este tesoro. 🌷');
        return;
    }
    const purchaseAudio = siteSoundEnabled && !window.navidad2026?.active() ? getAudioContext() : null;
    storeBusy = true;
    renderStore();
    setStatus(storeStatus, 'Preparando su tesoro…');
    try {
        const result = await supabaseRequest('/rest/v1/rpc/purchase_store_item', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_item_id: product.id })
        });
        sharedStore = Object.assign({}, sharedStore, {
            coins: Number(result && result.coins) || 0,
            items: Array.isArray(result && result.items) ? result.items : sharedStore.items
        });
        if (purchaseAudio && siteSoundEnabled) playTinyChime([523, 659, 784, 1046, 1318], .42);
        if (product.category === 'food') {
            await loadPetState().catch(() => {});
            setStatus(storeStatus, '¡Una porción recién hecha para Nube! 🦴');
        } else if (product.category === 'outfit' || product.category === 'accessory' || product.category === 'scene') {
            await loadPetState().catch(() => {});
            setStatus(storeStatus, product.category === 'scene' ? '¡Nuevo escenario listo para sus aventuras! 🌈' : '¡Su tesoro quedó guardado y Nube ya lo está usando! 🤍');
        } else {
            await loadVirtualHouse();
            setStatus(storeStatus, '¡Decoración especial desbloqueada! Ya pueden colocarla en la casa. ✨');
        }
    } catch (error) {
        setStatus(storeStatus, error.message || 'No se completó la compra. Vuelvan a intentarlo.');
    } finally {
        storeBusy = false;
        renderStore();
    }
}

async function equipStoreItem(product, action = 'equip') {
    if (!product || !storeOwns(product.id) || !sharedPet || storeBusy) return;
    try {
        if (product.category === 'outfit') {
            await savePetChanges({ outfit: product.id.slice('outfit:'.length) }, '¡Su cachorrito quedó precioso con su nuevo traje! 🎀');
        } else if (product.category === 'accessory') {
            await savePetChanges({ accessory: action === 'remove' ? 'none' : product.id.slice('accessory:'.length) }, action === 'remove' ? 'Nube ya está sin accesorio, tan bonito como siempre. 🤍' : '¡El accesorio le queda divino a Nube! ✨');
        } else if (product.category === 'scene') {
            await savePetChanges({ scene: product.id.slice('scene:'.length) }, '¡Nuevo escenario guardado para sus aventuras! 🌈');
        }
    } catch (error) {
        setStatus(storeStatus, error.message || 'No se pudo cambiar el accesorio.');
    }
    renderStore();
}

async function placeStoreDecoration(product) {
    if (!product || !product.decorId || !storeOwns(product.id) || !virtualHouse) return;
    const roomKey = product.group === 'Sala' ? 'sala' : product.group === 'Cocina' ? 'cocina' : 'jardin';
    const decorationId = 'special:' + product.decorId;
    if (storeProductIsPlaced(product)) return;
    houseOpenRooms.clear();
    houseOpenRooms.add('ground:' + roomKey);
    await addHouseDecoration('ground', roomKey, decorationId);
    const houseTab = document.querySelector('.tab-btn[aria-controls="tab10"]');
    if (houseTab) openTab({ currentTarget: houseTab }, 'tab10');
    window.requestAnimationFrame(() => {
        const room = document.querySelector('[data-room-id="ground:' + roomKey + '"]');
        if (room) room.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    setStatus(storeStatus, 'Su decoración ya está en ' + (product.group === 'Sala' ? 'la sala' : product.group === 'Cocina' ? 'la cocina' : 'el jardín de invierno') + '. La pueden reacomodar arrastrándola. 🏡');
    renderStore();
}

if (storeProductsContainer) {
    storeProductsContainer.addEventListener('click', event => {
        const button = event.target.closest('[data-store-action]');
        if (!button) return;
        const product = storeProducts.find(item => item.id === button.dataset.itemId);
        if (!product) return;
        if (button.dataset.storeAction === 'buy') purchaseStoreItem(product);
        else if (button.dataset.storeAction === 'equip-outfit' || button.dataset.storeAction === 'equip-accessory' || button.dataset.storeAction === 'equip-scene') equipStoreItem(product);
        else if (button.dataset.storeAction === 'unequip-accessory') equipStoreItem(product, 'remove');
        else if (button.dataset.storeAction === 'place-decor') placeStoreDecoration(product);
    });
}

document.querySelectorAll('[data-store-filter]').forEach(button => {
    button.addEventListener('click', () => {
        storeFilter = button.dataset.storeFilter || 'all';
        renderStore();
    });
});

function initializeVirtualFeatures() {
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
        setStatus(storeStatus, 'Conecta Supabase para compartir las monedas y compras de la tienda.');
        renderStore();
        return;
    }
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
        const names = { happy: 'Feliz', love: 'Cariñoso', curious: 'Curioso', sleepy: 'Soñoliento', sad: 'Triste', crying: 'Lloroso', excited: 'Entusiasmado', chubby: 'Sorprendido', thin: 'Hambriento' };
        petExpressionBubble.title = names[safeExpression];
        petExpressionBubble.setAttribute('aria-label', names[safeExpression]);
    }
}

let moodSlot = '';
const moodBands = [['sad', 'crying'], ['sleepy', 'curious'], ['happy', 'curious'], ['love', 'excited', 'happy']];
let restingMood = 'happy';
function updatePetExpression() {
    if (!sharedPet) return;
    if (Date.now() < showingLoveUntil) {
        setPetExpression('love');
        return;
    }
    if (currentPetAction) {
        setPetExpression(currentPetAction === 'eating' ? 'happy' : 'excited');
        return;
    }
    const band = Math.min(3, Math.floor((currentPetHappiness() || 0) / 25));
    const slot = band + '/' + Math.floor(Date.now() / 15000);
    if (slot !== moodSlot) {
        moodSlot = slot;
        const moods = moodBands[band];
        restingMood = moods[Math.floor(Math.random() * moods.length)];
    }
    setPetExpression(restingMood);
}


initializeVirtualFeatures();
setInterval(() => {
    if (!document.hidden && document.getElementById('tab8')?.classList.contains('active') && sharedPet) {
        renderHappiness();
        updatePetExpression();
    }
}, 15000);
if (supabaseReady) {
    const refreshMemories = () => {
        if (!editingMemoryId) return memoriesLoaded ? loadSharedMemories() : initializeSharedMemories();
    };
    const refreshGallery = () => {
        if (!editingGalleryId) return galleryLoaded ? loadGalleryItems() : initializeGallery();
    };
    const refreshPet = () => petControlsEnabled
        ? Promise.all([loadPetState(), loadPetAnswerHistory()])
        : initializePet();

    // La casa muestra los recuerdos, fotos, inventario y peso de la mascota.
    // La tienda también necesita la casa para saber qué decoraciones están colocadas.
    const readsByTab = {
        tab3: [refreshMemories],
        tab4: [loadReunionDate],
        tab5: [refreshMemories],
        tab6: [refreshMemories, loadDiaryStyle],
        tab7: [refreshGallery],
        tab8: [refreshPet, loadSharedStore],
        tab9: [loadGardenFlowers],
        tab10: [refreshMemories, refreshGallery, loadPetState, loadSharedStore, loadVirtualHouse],
        tab11: [loadPetState, loadVirtualHouse, loadSharedStore]
    };
    const pending = new Map();
    const lastReadAt = new Map();
    function readOnce(load) {
        if (Date.now() - (lastReadAt.get(load) || 0) < 12000) return pending.get(load);
        if (!pending.has(load)) {
            lastReadAt.set(load, Date.now());
            const request = Promise.resolve().then(load).finally(() => pending.delete(load));
            pending.set(load, request);
        }
        return pending.get(load);
    }
    async function refreshVisibleTab() {
        if (document.hidden) return;
        const tabId = document.querySelector('.tab-btn.active')?.getAttribute('aria-controls');
        const reads = readsByTab[tabId];
        if (!reads) return;
        await Promise.allSettled(reads.map(readOnce));
        if (document.hidden || !document.getElementById(tabId)?.classList.contains('active')) return;
        if (tabId === 'tab10' && !housePanelHasFocus()) renderVirtualHouse();
        if (tabId === 'tab11') renderStore();
    }
    document.addEventListener('shared-tab-change', refreshVisibleTab);
    document.addEventListener('visibilitychange', refreshVisibleTab);
    setInterval(refreshVisibleTab, 60000);
    refreshVisibleTab();
} else {
    initializeSharedMemories();
    initializeGallery();
    initializePet();
}
