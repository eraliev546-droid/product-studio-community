const photo = document.getElementById('photo-workspace');
const video = document.getElementById('video-workspace');
const photoButton = document.getElementById('photo-mode');
const videoButton = document.getElementById('video-mode');
const guide = document.getElementById('install-guide');
function switchMode(mode) {
  if (!video.hidden && mode === 'photo') window.dispatchEvent(new Event('product-studio-community:leave-video'));
  photo.hidden = mode !== 'photo';
  video.hidden = mode !== 'video';
  photoButton.setAttribute('aria-pressed', String(!photo.hidden));
  videoButton.setAttribute('aria-pressed', String(!video.hidden));
  location.hash = mode === 'video' ? 'video' : 'photo';
  window.dispatchEvent(new Event('product-studio-community:mode'));
}
photoButton.addEventListener('click', () => switchMode('photo'));
videoButton.addEventListener('click', () => switchMode('video'));
window.addEventListener('hashchange', () => {
  if (location.hash === '#video' && video.hidden) switchMode('video');
  if (location.hash === '#photo' && photo.hidden) switchMode('photo');
});
if (location.hash === '#video') switchMode('video');
let installEvent;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent=e; });
document.getElementById('install-toggle').onclick = async () => {
  if (installEvent) { try { await installEvent.prompt(); await installEvent.userChoice; } finally { installEvent=null; } }
  else { guide.hidden = !guide.hidden; if (!guide.hidden) guide.scrollIntoView({block:'nearest'}); }
};
document.getElementById('install-close').onclick = () => { guide.hidden = true; document.getElementById('install-toggle').focus(); };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
