import { useRef, type ComponentProps } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';

/**
 * drei's ContactShadows, wiped before every draw. It counts on the renderer
 * clearing its picture by itself, and the effect composer switches that off for
 * the whole renderer: without this, a piece that was moved or deleted left its
 * shadow on the floor until the 3D view was opened again.
 */
export default function FreshContactShadows(props: ComponentProps<typeof ContactShadows>) {
  const before = useRef(false);
  useFrame(({ gl }) => {
    before.current = gl.autoClear;
    gl.autoClear = true;
  }, -1);
  return (
    <>
      <ContactShadows {...props} />
      <PutBack before={before} />
    </>
  );
}

/** Mounted after the shadows, so it runs right after they are drawn. */
function PutBack({ before }: { before: { current: boolean } }) {
  const gl = useThree((s) => s.gl);
  useFrame(() => { gl.autoClear = before.current; });
  return null;
}
