import { useEffect, useRef, useState } from 'react';
import { Camera, Images, Sparkles, Trash2, X } from 'lucide-react';
import { sceneSnapshot, sceneView } from '../../lib/renderBridge';
import { getActiveId } from '../../lib/projects';
import { useI18n, t as translate } from '../../lib/i18n';
import { tapMedium } from '../../lib/haptics';
import { confirmDialog } from '../../lib/ui';
import { PHOTO_LIMIT, walkPhotos, type WalkPhoto } from '../../lib/walkPhotos';

export default function WalkCamera({ name, onRender }: { name: string; onRender: (photo: WalkPhoto) => void }) {
  const t = useI18n();
  const [project] = useState(getActiveId);
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const [selected, select] = useState<WalkPhoto>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  const locked = useRef(false);
  useEffect(() => {
    let alive = true;
    if (!project) { setMessage(translate('Save failed')); return; }
    void walkPhotos(project).then(list => { if (alive) setPhotos(list); })
      .catch(() => { if (alive) setMessage(translate('Save failed')); })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [project]);

  const capture = async () => {
    if (!project || locked.current || busy) return;
    locked.current = true;
    setBusy(true);
    try {
      const image = sceneSnapshot.current?.();
      if (!image) throw new Error();
      const photo = { id: crypto.randomUUID(), image, name, taken: Date.now(), view: sceneView.current?.() ?? 'interior' };
      setPhotos(await walkPhotos(project, photo));
      tapMedium();
      setMessage(t('Saved'));
    } catch { setMessage(t('Save failed')); }
    finally { locked.current = false; setBusy(false); }
  };

  const remove = async (photo: WalkPhoto) => {
    if (!project || !await confirmDialog(t('Delete'), photo.name, { danger: true, confirmLabel: t('Delete') })) return;
    try {
      const list = await walkPhotos(project, photo.id);
      setPhotos(list);
      select(list[0]);
      setMessage('');
    } catch { setMessage(t('Save failed')); select(undefined); }
  };

  return <>
    <div className="walk-frame" />
    <div className="camera-actions">
      <button className="walk-shutter" aria-label={t('Take photo')} disabled={busy || photos.length >= PHOTO_LIMIT} onClick={capture} />
      <button className="walk-album" aria-label={t('Saved photos')} disabled={!photos.length} onClick={() => select(photos[0])}>
        {photos.length ? <img src={photos[0].image} alt="" /> : <Images size={20} />}
      </button>
    </div>
    <div className="camera-count" role="status">{message || t('Saved photos')} · {photos.length}/{PHOTO_LIMIT}</div>
    {selected && <div className="walk-gallery" role="dialog" aria-label={t('Saved photos')}>
      <div><button aria-label={t('Close')} className="close-gallery" onClick={() => select(undefined)}><X /></button>
        <strong>{selected.name}</strong>
        <button aria-label={t('Delete')} onClick={() => remove(selected)}><Trash2 size={19} /></button></div>
      <img src={selected.image} alt={selected.name} />
      <div className="photo-strip">{photos.map(p =>
        <button key={p.id} aria-pressed={p === selected} onClick={() => select(p)}>
          <img src={p.image} alt={p.name + ' · ' + new Date(p.taken).toLocaleString()} />
        </button>)}</div>
      <button className="btn primary" onClick={() => onRender(selected)}><Sparkles size={17} />{t('AI render')}</button>
    </div>}
  </>;
}

export function CameraButton({ active, toggle }: { active: boolean; toggle: () => void }) {
  const t = useI18n();
  return <button className={active ? 'close-camera' : 'open-camera'} aria-label={active ? t('Close') : t('Take photo')} onClick={toggle}>
    {active ? <X /> : <Camera />}
  </button>;
}
