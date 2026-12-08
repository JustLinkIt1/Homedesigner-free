import { Home } from 'lucide-react';
import type { ProjectMeta } from '../../lib/projects';
import { coverOf } from '../../lib/path';
import { SHOWCASE_BY_ID, showcasePic } from '../../data/showcase';
import { SAMPLE_BY_ID, samplePreviewUrl } from '../../data/samples';
import { useTheme } from '../../lib/theme';

/** A project's picture: its own plan thumbnail, else the picture of the
 *  template it was started from, else a plain house mark. */
export default function ProjectPic({ project }: { project: ProjectMeta }) {
  const theme = useTheme((s) => s.theme);
  if (project.thumbnail) return <img src={project.thumbnail} alt="" />;
  const [kind, id] = (coverOf(project.id) ?? '').split(':');
  if (kind === 'showcase' && SHOWCASE_BY_ID[id]) return <img src={showcasePic(SHOWCASE_BY_ID[id].cover, theme)} alt="" />;
  if (kind === 'sample' && SAMPLE_BY_ID[id]?.hasPreview) return <img className="is-contain" src={samplePreviewUrl(id)} alt="" />;
  return <Home className="icon" />;
}
