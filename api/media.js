// Both URLs and object names are restricted to this app's public media.
import '../config.js';
export const config = { runtime: 'edge' };

function failure(status, message) {
    return new Response(message, {status, headers: {'Cache-Control':'no-store', 'Content-Type':'text/plain; charset=utf-8'}});
}

export default async function media(request) {
    if (!['GET','HEAD'].includes(request.method)) return failure(405,'Método no permitido');
    const params = new URL(request.url).searchParams;
    const kind = params.get('kind');
    const path = params.get('file') || '';
    const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    const photo = kind === 'photos' && new RegExp('^(songs|dedications)/'+uuid+'\\.jpg$','i').test(path);
    const gallery = kind === 'gallery' && new RegExp('^'+uuid+'\\.(jpg|mp4|webm|mov)$','i').test(path);
    if (!photo && !gallery) return failure(404,'Archivo desconocido');
    const {supabaseUrl, supabasePublishableKey} = globalThis.APP_CONFIG;
    const bucket = photo ? 'shared-memories' : 'shared-gallery';
    const url = supabaseUrl+'/storage/v1/object/public/'+bucket+'/'+path;
    const key = process.env.MEDIA_TRAFFIC_KEY;
    if (!key) return failure(503,'Protección de tráfico pendiente');
    const range = request.headers.get('range');
    if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return failure(416,'Rango no válido');
    if (request.method === 'GET') {
        // Reservar el tamaño completo antes de descargar cubre también un origen que ignore Range.
        const reservation = await fetch(supabaseUrl+'/rest/v1/rpc/reserve_media_bytes', {
            method:'POST', headers:{apikey:supabasePublishableKey,'Content-Type':'application/json'},
            body:JSON.stringify({access_key:key,requested_bucket:bucket,requested_path:path})
        });
        if (!reservation.ok) return failure(503,'Archivos temporalmente en pausa');
        const bytes = await reservation.json();
        if (bytes === -1) return failure(404,'Archivo desconocido');
        if (bytes === 0) return failure(429,'Descargas en pausa para cuidar la cuota gratuita.');
        if (!Number.isSafeInteger(bytes) || bytes < 1) return failure(503,'Presupuesto no disponible');
    }
    const upstream = await fetch(url,{method:request.method,headers:range?{Range:range}:{},redirect:'manual'});
    if (!upstream.ok) return failure(upstream.status >= 400 ? upstream.status : 502,'No se pudo cargar el archivo');
    const headers = new Headers();
    for (const name of ['content-type','content-length','content-range','accept-ranges','etag','last-modified']) {
        if (upstream.headers.has(name)) headers.set(name,upstream.headers.get(name));
    }
    headers.set('Cache-Control','public, max-age=86400');
    headers.set('Vercel-CDN-Cache-Control',upstream.status===200 && request.method==='GET' ? 'public, max-age=604800' : 'no-store');
    return new Response(upstream.body,{status:upstream.status,headers});
}