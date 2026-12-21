const $ = id => document.getElementById(id);
const SUPABASE_URL = 'https://vlzqrnncogyavtzvmuhu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_wwESUtPhvFf0eQZ0SuLmvg_DC61Sa-0';
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const grid = $('grid'), msg = $('msg');
const audio = $('audio'), player = $('player'), playBtn = $('play'), bar = $('bar');
let session = null, user = null, allTracks = [], archiveTracks = [], audiusTracks = [], current = null, view = 'catalogue', reportTrack = null, isAdmin = false;
let favIds = new Set();

const say = (el, text) => { el.textContent = text || ''; };
const escapeText = value => String(value ?? '');
const formatTime = seconds => {
  if (!Number.isFinite(seconds)) return '';
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return m + ':' + String(s).padStart(2, '0');
};

async function ensureProfile() {
  if (!user) return;
  const { data } = await db.from('dhs_profiles').select('id').eq('id', user.id).maybeSingle();
  if (!data) {
    const handle = (user.email || 'auditeur').split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'auditeur';
    const { error } = await db.from('dhs_profiles').insert({
      id: user.id, handle: handle + '-' + user.id.slice(0, 4),
      display_name: $('signupName').value.trim() || handle
    });
    if (error) console.warn('Profil DH Studio :', error.message);
  }
}

async function refreshAuth() {
  const { data } = await db.auth.getSession();
  session = data.session;
  user = session?.user || null;
  $('authForms').hidden = !!user;
  $('signOut').hidden = !user;
  say($('accountStatus'), user ? 'Connecté. Ton compte auditeur est prêt.' : 'Connecte-toi ou crée un compte pour utiliser toutes les fonctions.');
  if (user) {
    await ensureProfile();
    const adminCheck = await db.from('dhs_admins').select('user_id').eq('user_id', user.id).maybeSingle();
    isAdmin = !!adminCheck.data;
    $('adminTab').hidden = !isAdmin;
    if (!isAdmin && view === 'admin') setView('catalogue');
    await loadFavorites();
    await loadArtistProfile();
  } else {
    isAdmin = false;
    $('adminTab').hidden = true;
    $('adminPanel').hidden = true;
    favIds = new Set();
    $('artistStatus').textContent = 'Connecte-toi pour accéder à ton espace artiste.';
    $('artistForm').hidden = true;
    $('uploadForm').hidden = true;
    $('myTracks').replaceChildren();
  }
  await loadTracks();
}

async function loadFavorites() {
  if (!user) return;
  const { data, error } = await db.from('dhs_favorites').select('track_id').eq('user_id', user.id);
  if (!error) favIds = new Set((data || []).map(x => x.track_id));
}

async function loadTracks() {
  say(msg, 'Chargement des morceaux publiés…');
  grid.replaceChildren();
  const { data, error } = await db
    .from('dhs_tracks')
    .select('id,title,description,audio_path,cover_path,duration_seconds,created_at,artist_id,dhs_artist_profiles!inner(artist_name)')
    .eq('status', 'published')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    say(msg, 'Impossible de charger le catalogue : ' + error.message);
    return;
  }
  allTracks = data || [];
  say(msg, allTracks.length ? '' : 'Le catalogue est prêt, mais aucun morceau complet n’a encore été validé. Les morceaux publiés par les artistes apparaîtront ici.');
  renderHomeRecommendations();
  render();
}

function renderHomeRecommendations() {
  const shelf = $('homeRecommendations');
  if (!shelf) return;
  shelf.replaceChildren();
  const picks = allTracks.slice(0, 8);
  if (!picks.length) {
    const empty = document.createElement('p'); empty.className = 'muted';
    empty.textContent = 'Les premiers titres validés par les artistes apparaîtront ici.';
    shelf.append(empty); return;
  }
  picks.forEach(track => {
    const item = document.createElement('button'); item.className = 'recommendation-card';
    const cover = document.createElement('img'); cover.alt = ''; cover.loading = 'lazy';
    cover.src = track.cover_path ? db.storage.from('dhs-covers').getPublicUrl(track.cover_path).data.publicUrl : '';
    const title = document.createElement('strong'); title.textContent = track.title;
    const artist = document.createElement('span'); artist.textContent = track.dhs_artist_profiles?.artist_name || 'Artiste';
    item.append(cover, title, artist);
    item.addEventListener('click', () => playTrack(track));
    shelf.append(item);
  });
}
function visibleTracks() {
  if (view === 'favs') return allTracks.filter(t => favIds.has(t.id));
  const q = $('q').value.trim().toLocaleLowerCase('fr');
  if (!q) return allTracks;
  return allTracks.filter(t => (t.title + ' ' + (t.dhs_artist_profiles?.artist_name || '')).toLocaleLowerCase('fr').includes(q));
}

function render() {
  grid.replaceChildren();
  const tracks = visibleTracks();
  if (view === 'favs' && !tracks.length) say(msg, user ? 'Tu n’as pas encore de favoris.' : 'Connecte-toi pour retrouver tes favoris.');
  else if (tracks.length) say(msg, '');
  tracks.forEach(t => {
    const card = document.createElement('article');
    card.className = 'card' + (current?.id === t.id ? ' now' : '');
    const cover = document.createElement('img');
    cover.alt = ''; cover.loading = 'lazy';
    cover.src = t.cover_path ? db.storage.from('dhs-covers').getPublicUrl(t.cover_path).data.publicUrl : '';
    const play = document.createElement('button');
    play.className = 'track-open';
    const name = document.createElement('strong'); name.textContent = t.title;
    const artist = document.createElement('span'); artist.textContent = t.dhs_artist_profiles?.artist_name || 'Artiste';
    const duration = document.createElement('small'); duration.textContent = formatTime(t.duration_seconds);
    play.append(cover, name, artist, duration);
    play.addEventListener('click', () => playTrack(t));
    const actions = document.createElement('div'); actions.className = 'card-actions';
    const fav = document.createElement('button'); fav.className = 'fav'; fav.textContent = favIds.has(t.id) ? '♥ Favori' : '♡ Favori';
    fav.addEventListener('click', () => toggleFavorite(t));
    const report = document.createElement('button'); report.className = 'report-button'; report.textContent = 'Signaler';
    report.addEventListener('click', () => openReport(t));
    actions.append(fav, report);
    card.append(play, actions); grid.append(card);
  });
}


async function searchAudius(query) {
  const status = $('audiusStatus'), list = $('audiusGrid');
  list.replaceChildren();
  const term = String(query || '').trim();
  if (!term) { say(status, 'Saisis un titre, un artiste, un pays ou un style.'); return; }
  say(status, 'Recherche dans les catalogues musicaux…');
  const hosts = ['https://api.audius.co/v1', 'https://discoveryprovider.audius.co/v1'];
  let lastError = null;
  let found = null;

  // Audius exposes both a track-only search and a general search endpoint.
  // Try both on each public API host; /search/full nests tracks in data.tracks.items.
  for (const host of hosts) {
    for (const endpoint of ['/tracks/search', '/search/full']) {
      try {
        const url = new URL(host + endpoint);
        url.searchParams.set('query', term);
        url.searchParams.set('limit', '50');
        url.searchParams.set('sort_method', 'relevant');
        if (endpoint === '/search/full') url.searchParams.set('kind', 'tracks');
        url.searchParams.set('app_name', 'DevHackersStudio');
        const response = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('Service ' + response.status);
        const body = await response.json();
        if (body.error) throw new Error(String(body.error));
        const data = body.data;
        let tracks = [];
        if (Array.isArray(data)) tracks = data;
        else if (data && Array.isArray(data.tracks)) tracks = data.tracks;
        else if (data?.tracks && Array.isArray(data.tracks.items)) tracks = data.tracks.items;
        else if (data?.tracks && Array.isArray(data.tracks.data)) tracks = data.tracks.data;
        if (!tracks.length && !Array.isArray(data) && !data?.tracks) {
          throw new Error('Format de réponse non reconnu.');
        }
        found = { tracks, host };
        if (tracks.length) break;
      } catch (error) {
        lastError = error;
      }
    }
    if (found?.tracks.length) break;
  }

  if (!found) {
    audiusTracks = [];
    renderAudius();
    say(status, 'Le service de recherche ne répond pas. ' + (lastError?.message || 'Erreur réseau') + '.');
    return;
  }

  audiusTracks = found.tracks.filter(t => t && t.id && t.title).map(t => ({
    id: 'audius-' + t.id,
    source: 'audius',
    audiusId: t.id,
    title: t.title,
    artist: t.user?.name || t.artist_name || 'Artiste',
    duration: Number(t.duration) || null,
    coverUrl: typeof t.artwork === 'string' ? t.artwork : (t.artwork?.['480x480'] || t.artwork?.['150x150'] || ''),
    streamUrl: found.host + '/tracks/' + encodeURIComponent(t.id) + '/stream',
    archiveUrl: t.permalink || 'https://audius.co'
  }));
  renderAudius();
  say(status, audiusTracks.length
    ? audiusTracks.length + ' résultat(s) trouvé(s). Les titres disponibles dépendent des artistes présents dans le catalogue.'
    : 'Aucun résultat dans ce catalogue pour « ' + term + ' ». Essaie un titre ou un nom d’artiste différent.');
}
function renderAudius() {
  const list = $('audiusGrid');
  list.replaceChildren();
  audiusTracks.forEach(track => {
    const card = document.createElement('article'); card.className = 'card' + (current?.id === track.id ? ' now' : '');
    const play = document.createElement('button'); play.className = 'track-open';
    const cover = document.createElement('img'); cover.alt = ''; cover.loading = 'lazy'; cover.src = track.coverUrl;
    cover.onerror = () => { cover.hidden = true; };
    const name = document.createElement('strong'); name.textContent = track.title;
    const artist = document.createElement('span'); artist.textContent = track.artist;
    const duration = document.createElement('small'); duration.textContent = track.duration ? formatTime(track.duration) : 'Morceau complet si disponible';
    play.append(cover, name, artist, duration);
    play.addEventListener('click', () => playTrack(track));
    const actions = document.createElement('div'); actions.className = 'card-actions';
    const source = document.createElement('a'); source.href = track.archiveUrl; source.target = '_blank'; source.rel = 'noopener noreferrer'; source.textContent = 'Fiche originale et informations de droits';
    actions.append(source); card.append(play, actions); list.append(card);
  });
}


async function searchPlatforms(query) {
  const status = $('platformStatus');
  const youtubeList = $('youtubeGrid');
  const spotifyList = $('spotifyGrid');
  youtubeList.replaceChildren();
  spotifyList.replaceChildren();
  const term = String(query || '').trim();
  if (!term) { say(status, 'Saisis un titre, un artiste ou un style.'); return; }
  if (!user) {
    say(status, 'Connecte-toi pour utiliser la recherche sécurisée YouTube + Spotify.');
    return;
  }
  say(status, 'Recherche dans YouTube et Spotify…');
  const { data, error } = await db.functions.invoke('platform-search', { body: { query: term } });
  if (error || data?.error) {
    say(status, 'Recherche indisponible : ' + (data?.error || error?.message || 'erreur inconnue'));
    return;
  }

  const renderResults = (items, target, platform) => {
    (items || []).forEach(item => {
      const card = document.createElement('article');
      card.className = 'card platform-card';
      const link = document.createElement('a');
      link.className = 'track-open platform-result-link';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const cover = document.createElement('img');
      cover.alt = '';
      cover.loading = 'lazy';
      cover.src = item.image || '';
      if (!item.image) cover.hidden = true;
      const title = document.createElement('strong');
      title.textContent = item.title || 'Sans titre';
      const artist = document.createElement('span');
      artist.textContent = item.artist || platform;
      link.append(cover, title, artist);
      if (item.album) {
        const album = document.createElement('small');
        album.textContent = item.album;
        link.append(album);
      }
      card.append(link);
      target.append(card);
    });
  };
  renderResults(data.youtube?.results, youtubeList, 'YouTube');
  renderResults(data.spotify?.results, spotifyList, 'Spotify');
  const youtubeCount = data.youtube?.results?.length || 0;
  const spotifyCount = data.spotify?.results?.length || 0;
  const missing = [];
  if (!data.setup?.youtube) missing.push('YouTube');
  if (!data.setup?.spotify) missing.push('Spotify');
  let message = youtubeCount + ' résultat(s) YouTube · ' + spotifyCount + ' résultat(s) Spotify.';
  if (missing.length) message += ' Configuration manquante : ' + missing.join(' et ') + '.';
  if (!youtubeCount && !spotifyCount && !missing.length) message += ' Aucun résultat trouvé.';
  say(status, message);
}

async function searchArchive(query) {
  const status = $('archiveStatus'), list = $('archiveGrid');
  list.replaceChildren();
  if (!query.trim()) { say(status, 'Saisis un titre, un artiste ou un genre.'); return; }
  say(status, 'Recherche de morceaux complets avec licence domaine public ou CC0…');
  try {
    const params = new URLSearchParams({
      q: 'mediatype:audio AND (licenseurl:*publicdomain* OR licenseurl:*cc0*) AND (' + query.trim().replace(/[():"]/g, ' ') + ')',
      'fl[]': 'identifier,title,creator,licenseurl',
      rows: '40', page: '1', output: 'json'
    });
    const response = await fetch('https://archive.org/advancedsearch.php?' + params.toString());
    if (!response.ok) throw new Error('Le catalogue d’archives est momentanément indisponible.');
    const payload = await response.json();
    const docs = (payload.response?.docs || []).filter(x => /publicdomain|cc0/i.test(x.licenseurl || ''));
    const resolved = await Promise.all(docs.slice(0, 20).map(async item => {
      try {
        const metaResponse = await fetch('https://archive.org/metadata/' + encodeURIComponent(item.identifier));
        if (!metaResponse.ok) return null;
        const meta = await metaResponse.json();
        const license = String(meta.metadata?.licenseurl || item.licenseurl || '');
        if (!/publicdomain|cc0/i.test(license)) return null;
        const files = (meta.files || []).filter(f => {
          const name = String(f.name || '').toLowerCase();
          const format = String(f.format || '').toLowerCase();
          return /\.(mp3|ogg|flac|wav|m4a)$/i.test(name) &&
            !/thumbnail|sample|_spectrogram|metadata/i.test(name) &&
            !/thumbnail|spectrogram/i.test(format);
        }).sort((a,b) => (Number(b.size)||0) - (Number(a.size)||0));
        if (!files.length) return null;
        const file = files[0];
        return {
          id: 'ia-' + item.identifier,
          source: 'archive',
          title: meta.metadata?.title || item.title || 'Enregistrement sans titre',
          artist: meta.metadata?.creator || item.creator || 'Artiste non renseigné',
          license,
          audioUrl: 'https://archive.org/download/' + encodeURIComponent(item.identifier) + '/' + file.name.split('/').map(encodeURIComponent).join('/'),
          coverUrl: 'https://archive.org/services/img/' + encodeURIComponent(item.identifier),
          duration: Number(file.length) || null,
          archiveUrl: 'https://archive.org/details/' + encodeURIComponent(item.identifier)
        };
      } catch (_) { return null; }
    }));
    archiveTracks = resolved.filter(Boolean);
    renderArchive();
    say(status, archiveTracks.length
      ? archiveTracks.length + ' enregistrement(s) trouvé(s). Vérifie la licence sur la fiche source avant toute réutilisation ou redistribution.'
      : 'Aucun fichier audio avec licence domaine public ou CC0 vérifiable trouvé pour cette recherche.');
  } catch (error) {
    say(status, error.message || 'Impossible de joindre les archives.');
  }
}
function renderArchive() {
  const list = $('archiveGrid');
  list.replaceChildren();
  archiveTracks.forEach(track => {
    const card = document.createElement('article'); card.className = 'card' + (current?.id === track.id ? ' now' : '');
    const play = document.createElement('button'); play.className = 'track-open';
    const cover = document.createElement('img'); cover.alt = ''; cover.loading = 'lazy'; cover.src = track.coverUrl;
    cover.onerror = () => { cover.hidden = true; };
    const name = document.createElement('strong'); name.textContent = track.title;
    const artist = document.createElement('span'); artist.textContent = track.artist;
    const duration = document.createElement('small'); duration.textContent = track.duration ? formatTime(track.duration) : 'Audio complet';
    play.append(cover, name, artist, duration);
    play.addEventListener('click', () => playTrack(track));
    const actions = document.createElement('div'); actions.className = 'card-actions';
    const source = document.createElement('a'); source.href = track.archiveUrl; source.target = '_blank'; source.rel = 'noopener noreferrer'; source.textContent = 'Voir la licence et la source';
    actions.append(source); card.append(play, actions); list.append(card);
  });
}

async function playTrack(track) {
  current = track;
  say(msg, 'Préparation de la lecture…');
  if (track.source === 'audius') {
    audio.src = track.streamUrl;
    $('pcover').src = track.coverUrl || '';
    $('ptitle').textContent = track.title;
    $('partist').textContent = track.artist;
    player.hidden = false;
    audio.play().then(() => say(msg, '')).catch(() => say(msg, 'Lecture non disponible pour ce morceau. Essaie de l’ouvrir sur Audius.'));
    renderAudius();
    return;
  }
  if (track.source === 'archive') {
    audio.src = track.audioUrl;
    $('pcover').src = track.coverUrl;
    $('ptitle').textContent = track.title;
    $('partist').textContent = track.artist + ' · Internet Archive';
    player.hidden = false;
    audio.play().then(() => say(msg, '')).catch(() => say(msg, 'Appuie sur lecture pour démarrer le morceau.'));
    renderArchive();
    return;
  }
  const { data, error } = await db.storage.from('dhs-audio').createSignedUrl(track.audio_path, 3600);
  if (error) { say(msg, 'Lecture indisponible : ' + error.message); return; }
  audio.src = data.signedUrl;
  $('pcover').src = track.cover_path ? db.storage.from('dhs-covers').getPublicUrl(track.cover_path).data.publicUrl : '';
  $('ptitle').textContent = track.title;
  $('partist').textContent = track.dhs_artist_profiles?.artist_name || 'Artiste';
  player.hidden = false;
  audio.play().then(() => say(msg, '')).catch(() => say(msg, 'Appuie sur lecture pour démarrer le morceau.'));
  render();
}

async function toggleFavorite(track) {
  if (!user) { say($('accountStatus'), 'Connecte-toi pour enregistrer tes favoris.'); return; }
  if (favIds.has(track.id)) {
    const { error } = await db.from('dhs_favorites').delete().eq('user_id', user.id).eq('track_id', track.id);
    if (!error) favIds.delete(track.id);
  } else {
    const { error } = await db.from('dhs_favorites').insert({ user_id: user.id, track_id: track.id });
    if (!error) favIds.add(track.id); else say(msg, error.message);
  }
  render();
}

async function loadArtistProfile() {
  if (!user) return;
  const { data, error } = await db.from('dhs_artist_profiles').select('*').eq('user_id', user.id).maybeSingle();
  $('artistForm').hidden = false;
  $('uploadForm').hidden = !data;
  if (data) {
    $('artistName').value = data.artist_name;
    $('artistBio').value = data.bio || '';
    say($('artistStatus'), 'Statut du profil : ' + data.review_status + '. Les morceaux envoyés attendent une vérification avant leur publication.');
    await loadMyTracks();
  } else {
    say($('artistStatus'), 'Crée ton profil artiste. Il sera vérifié avant que tes morceaux puissent être publiés.');
    $('myTracks').replaceChildren();
  }
}

async function loadMyTracks() {
  const { data, error } = await db.from('dhs_tracks').select('title,status,created_at').eq('artist_id', user.id).order('created_at', { ascending: false });
  const list = $('myTracks'); list.replaceChildren();
  if (error) { say($('artistStatus'), error.message); return; }
  (data || []).forEach(track => {
    const item = document.createElement('p'); item.className = 'track-row';
    item.textContent = track.title + ' — ' + track.status;
    list.append(item);
  });
  if (!data?.length) list.textContent = 'Aucun morceau envoyé pour le moment.';
}

$('signInForm').addEventListener('submit', async e => {
  e.preventDefault();
  say($('accountStatus'), 'Connexion…');
  const { error } = await db.auth.signInWithPassword({ email: $('loginEmail').value.trim(), password: $('loginPassword').value });
  say($('accountStatus'), error ? error.message : 'Connexion réussie.');
  if (!error) await refreshAuth();
});

$('signUpForm').addEventListener('submit', async e => {
  e.preventDefault();
  say($('accountStatus'), 'Création du compte…');
  const { data, error } = await db.auth.signUp({
    email: $('signupEmail').value.trim(),
    password: $('signupPassword').value,
    options: { data: { display_name: $('signupName').value.trim() } }
  });
  if (error) { say($('accountStatus'), error.message); return; }
  if (data.session) await refreshAuth();
  else say($('accountStatus'), 'Compte créé. Vérifie ta boîte mail pour confirmer ton adresse avant de te connecter.');
});

$('signOut').addEventListener('click', async () => {
  await db.auth.signOut();
  await refreshAuth();
});

$('artistForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!user) { say($('artistStatus'), 'Connecte-toi avant de créer ton profil.'); return; }
  const profileValues = { artist_name: $('artistName').value.trim(), bio: $('artistBio').value.trim() };
  const existing = await db.from('dhs_artist_profiles').select('user_id').eq('user_id', user.id).maybeSingle();
  let error = existing.error;
  if (!error && existing.data) {
    const result = await db.from('dhs_artist_profiles').update(profileValues).eq('user_id', user.id);
    error = result.error;
  } else if (!error) {
    const result = await db.from('dhs_artist_profiles').insert({ user_id: user.id, ...profileValues });
    error = result.error;
  }
  say($('artistStatus'), error ? error.message : 'Profil envoyé. Il sera vérifié avant toute publication.');
  if (!error) await loadArtistProfile();
});

$('uploadForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!user) { say($('artistStatus'), 'Connecte-toi avant d’envoyer un morceau.'); return; }
  const audioFile = $('audioFile').files[0], coverFile = $('coverFile').files[0];
  if (!audioFile || audioFile.size > 50 * 1024 * 1024) { say($('artistStatus'), 'Choisis un fichier audio de 50 Mo maximum.'); return; }
  if (coverFile && coverFile.size > 5 * 1024 * 1024) { say($('artistStatus'), 'La pochette doit faire 5 Mo maximum.'); return; }
  if (!$('rightsCheck').checked) { say($('artistStatus'), 'Confirme les droits de diffusion avant l’envoi.'); return; }
  say($('artistStatus'), 'Envoi du morceau…');
  const ext = (audioFile.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '');
  const audioPath = user.id + '/' + crypto.randomUUID() + '.' + ext;
  let coverPath = null;
  const audioUpload = await db.storage.from('dhs-audio').upload(audioPath, audioFile, { contentType: audioFile.type || 'audio/mpeg', upsert: false });
  if (audioUpload.error) { say($('artistStatus'), audioUpload.error.message); return; }
  if (coverFile) {
    const coverExt = (coverFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    coverPath = user.id + '/' + crypto.randomUUID() + '.' + coverExt;
    const coverUpload = await db.storage.from('dhs-covers').upload(coverPath, coverFile, { contentType: coverFile.type, upsert: false });
    if (coverUpload.error) {
      await db.storage.from('dhs-audio').remove([audioPath]);
      say($('artistStatus'), coverUpload.error.message); return;
    }
  }
  let duration = null;
  try {
    const localUrl = URL.createObjectURL(audioFile);
    duration = await new Promise(resolve => {
      const probe = new Audio(); probe.preload = 'metadata';
      probe.onloadedmetadata = () => { URL.revokeObjectURL(localUrl); resolve(Number.isFinite(probe.duration) ? Math.round(probe.duration) : null); };
      probe.onerror = () => { URL.revokeObjectURL(localUrl); resolve(null); };
      probe.src = localUrl;
    });
  } catch (_) {}
  const { error } = await db.from('dhs_tracks').insert({
    artist_id: user.id, title: $('trackTitle').value.trim(),
    description: $('trackDescription').value.trim(), audio_path: audioPath,
    cover_path: coverPath, duration_seconds: duration, rights_confirmed: true
  });
  if (error) {
    await db.storage.from('dhs-audio').remove([audioPath]);
    if (coverPath) await db.storage.from('dhs-covers').remove([coverPath]);
    say($('artistStatus'), error.message); return;
  }
  $('uploadForm').reset();
  say($('artistStatus'), 'Morceau envoyé. Il reste privé jusqu’à sa vérification.');
  await loadMyTracks();
});

function openReport(track) {
  if (!user) { say($('accountStatus'), 'Connecte-toi pour signaler un morceau.'); return; }
  reportTrack = track;
  say($('reportTrackName'), track.title + ' — ' + (track.dhs_artist_profiles?.artist_name || 'Artiste'));
  $('reportForm').hidden = false;
  $('reportForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
$('cancelReport').addEventListener('click', () => { $('reportForm').hidden = true; reportTrack = null; });
$('reportForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!user || !reportTrack) return;
  const { error } = await db.from('dhs_reports').insert({
    reporter_id: user.id, track_id: reportTrack.id,
    reason: $('reportReason').value, details: $('reportDetails').value.trim()
  });
  say(msg, error ? error.message : 'Signalement envoyé. Merci.');
  if (!error) { $('reportForm').reset(); $('reportForm').hidden = true; reportTrack = null; }
});


function adminButton(label, callback) {
  const button = document.createElement('button');
  button.className = 'admin-action';
  button.textContent = label;
  button.addEventListener('click', callback);
  return button;
}
function adminRow(titleText, detailText, actions) {
  const row = document.createElement('article');
  row.className = 'admin-row';
  const info = document.createElement('div');
  const titleEl = document.createElement('strong'); titleEl.textContent = titleText;
  const detail = document.createElement('p'); detail.textContent = detailText || '';
  info.append(titleEl, detail);
  const controls = document.createElement('div'); controls.className = 'admin-actions';
  actions.forEach(a => controls.append(adminButton(a.label, a.run)));
  row.append(info, controls);
  return row;
}
async function runAdminAction(fn, args, successText) {
  say($('adminStatus'), 'Mise à jour…');
  const { error } = await db.rpc(fn, args);
  if (error) { say($('adminStatus'), error.message); return; }
  say($('adminStatus'), successText);
  await loadAdminPanel();
  await loadTracks();
}
async function loadAdminPanel() {
  if (!isAdmin) return;
  say($('adminStatus'), 'Chargement des demandes, morceaux et signalements…');
  const [artists, tracks, reports] = await Promise.all([
    db.from('dhs_artist_profiles').select('user_id,artist_name,bio,review_status,created_at').order('created_at',{ascending:false}),
    db.from('dhs_tracks').select('id,title,status,artist_id,created_at,dhs_artist_profiles(artist_name)').order('created_at',{ascending:false}),
    db.from('dhs_reports').select('id,reason,details,status,created_at,dhs_tracks(title)').order('created_at',{ascending:false})
  ]);
  if (!artists.error && !tracks.error && !reports.error) {
    $('adminArtistCount').textContent = (artists.data || []).length;
    $('adminTrackCount').textContent = (tracks.data || []).length;
    $('adminPendingCount').textContent = (artists.data || []).filter(x => x.review_status === 'pending').length + (tracks.data || []).filter(x => x.status === 'pending').length;
    $('adminReportCount').textContent = (reports.data || []).filter(x => x.status !== 'closed').length;
  }
  if (artists.error || tracks.error || reports.error) {
    say($('adminStatus'), artists.error?.message || tracks.error?.message || reports.error?.message || 'Erreur de chargement.');
    return;
  }
  const artistList=$('adminArtists'), trackList=$('adminTracks'), reportList=$('adminReports');
  artistList.replaceChildren(); trackList.replaceChildren(); reportList.replaceChildren();
  (artists.data||[]).forEach(a => artistList.append(adminRow(a.artist_name, 'Statut : '+a.review_status+' · '+(a.bio||'Sans biographie'), [
    {label:'Approuver',run:()=>runAdminAction('dhs_admin_set_artist_status',{p_user_id:a.user_id,p_status:'approved'},'Artiste approuvé.')},
    {label:'Refuser',run:()=>runAdminAction('dhs_admin_set_artist_status',{p_user_id:a.user_id,p_status:'rejected'},'Profil refusé.')},
    {label:'Suspendre',run:()=>runAdminAction('dhs_admin_set_artist_status',{p_user_id:a.user_id,p_status:'suspended'},'Artiste suspendu.')}
  ])));
  if (!(artists.data||[]).length) artistList.textContent='Aucune demande artiste.';
  (tracks.data||[]).forEach(t => trackList.append(adminRow(t.title, 'Artiste : '+(t.dhs_artist_profiles?.artist_name||'Inconnu')+' · Statut : '+t.status, [
    {label:'Écouter',run:()=>playTrack(t)},
    {label:'Publier',run:()=>runAdminAction('dhs_admin_set_track_status',{p_track_id:t.id,p_status:'published'},'Morceau publié.')},
    {label:'Refuser',run:()=>runAdminAction('dhs_admin_set_track_status',{p_track_id:t.id,p_status:'rejected'},'Morceau refusé.')},
    {label:'Retirer',run:()=>runAdminAction('dhs_admin_set_track_status',{p_track_id:t.id,p_status:'removed'},'Morceau retiré du catalogue.')}
  ])));
  if (!(tracks.data||[]).length) trackList.textContent='Aucun morceau envoyé.';
  (reports.data||[]).forEach(r => reportList.append(adminRow(r.reason+' — '+(r.dhs_tracks?.title||'Morceau supprimé'), 'Statut : '+r.status+' · '+(r.details||'Sans détail'), [
    {label:'En cours',run:()=>runAdminAction('dhs_admin_set_report_status',{p_report_id:r.id,p_status:'reviewing'},'Signalement en cours de traitement.')},
    {label:'Clôturer',run:()=>runAdminAction('dhs_admin_set_report_status',{p_report_id:r.id,p_status:'closed'},'Signalement clôturé.')}
  ])));
  if (!(reports.data||[]).length) reportList.textContent='Aucun signalement.';
  say($('adminStatus'), 'Administration chargée. Les changements sont enregistrés dans Supabase.');
}

function setView(next) {
  if (next === 'admin' && !isAdmin) next = 'catalogue';
  view = next;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === next));
  $('cataloguePanel').hidden = next !== 'catalogue' && next !== 'favs';
  $('audiusPanel').hidden = next !== 'audius';
  $('archivePanel').hidden = next !== 'archive';
  $('artistPanel').hidden = next !== 'artist';
  $('adminPanel').hidden = next !== 'admin' || !isAdmin;
  $('catalogueHeading').textContent = next === 'favs' ? 'Ta bibliothèque' : 'Catalogue musical';
  if (next === 'catalogue' || next === 'favs') { $('q').value = ''; render(); }
  if (next === 'artist') $('artistPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (next === 'admin' && isAdmin) loadAdminPanel();
}
$('moodSuggestions')?.addEventListener('click', e => {
  const tile = e.target.closest('[data-query]');
  if (!tile) return;
  const query = tile.dataset.query;
  setView('audius');
  $('audiusQuery').value = query;
  searchAudius(query);
});
$('adminFilter')?.addEventListener('input', () => {
  const query = $('adminFilter').value.trim().toLocaleLowerCase('fr');
  document.querySelectorAll('.admin-list .admin-row').forEach(row => {
    row.hidden = query && !row.textContent.toLocaleLowerCase('fr').includes(query);
  });
});
$('adminRefresh')?.addEventListener('click', () => loadAdminPanel());
document.querySelectorAll('[data-discover-query]').forEach(button => button.addEventListener('click', () => {
  const query = button.dataset.discoverQuery || '';
  setView('audius');
  $('audiusQuery').value = query;
  searchAudius(query);
}));
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
$('search').addEventListener('submit', e => { e.preventDefault(); view = 'catalogue'; document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === 'catalogue')); render(); });
$('audiusSearchForm')?.addEventListener('submit', e => { e.preventDefault(); searchAudius($('audiusQuery').value); });
$('platformSearchForm')?.addEventListener('submit', e => { e.preventDefault(); searchPlatforms($('platformQuery').value); });
$('archiveSearchForm')?.addEventListener('submit', e => { e.preventDefault(); searchArchive($('archiveQuery').value); });
$('q').addEventListener('input', () => { if (view !== 'catalogue') { view = 'catalogue'; document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === 'catalogue')); } render(); });

playBtn.addEventListener('click', () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); });
audio.addEventListener('play', () => playBtn.textContent = '❚❚');
audio.addEventListener('pause', () => playBtn.textContent = '▶');
audio.addEventListener('timeupdate', () => { if (audio.duration) bar.value = audio.currentTime / audio.duration * 100; });
bar.addEventListener('input', () => { if (audio.duration) audio.currentTime = bar.value / 100 * audio.duration; });
audio.addEventListener('ended', () => {
  const tracks = visibleTracks(), i = tracks.findIndex(t => current && t.id === current.id);
  if (i >= 0 && tracks[i + 1]) playTrack(tracks[i + 1]);
});
refreshAuth();
