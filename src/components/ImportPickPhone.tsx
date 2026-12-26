import { UploadCloud } from 'lucide-react';
import { useI18n } from '../lib/i18n';

/** First screen of the import window in the installed Android app. The website
 *  keeps its own text in ImportDialog.tsx. */
export default function ImportPickPhone({
  onChoose,
  noFile,
  error,
  onSample,
}: {
  onChoose: () => void;
  /** The file picker was closed without a file. */
  noFile: boolean;
  error: string | null;
  /** Given only when the sample button should show (empty design). */
  onSample?: () => void;
}) {
  const t = useI18n();
  return (
    <>
      <div className="dropzone phone" onClick={onChoose}>
        <UploadCloud className="big" />
        <p>
          <strong>{t('Choose your floor plan')}</strong>
        </p>
        <p className="muted">{t('A PDF, a clear photo of a printed plan, or a DXF or DWG file.')}</p>
        {/* No onClick here: the click bubbles to the box, so the picker opens once. */}
        <button type="button" className="btn primary">
          {t('Choose a file')}
        </button>
      </div>
      {/* Above the sample button: the text says "the sample below". */}
      {noFile && !error && (
        <p className="muted" role="status" style={{ marginTop: 12 }}>
          {onSample
            ? t('No file chosen yet. A photo of a printed plan works too, or try the sample below.')
            : t('No file chosen yet. A photo of a printed plan works too.')}
        </p>
      )}
      {onSample && (
        <button type="button" className="btn" style={{ width: '100%', marginTop: 12 }} onClick={onSample}>
          {t('Try a sample PDF')} · 12 m
        </button>
      )}
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', marginTop: 12 }}>
          {error}
        </p>
      )}
    </>
  );
}
