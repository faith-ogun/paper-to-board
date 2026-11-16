import { Composition } from "remotion";
import { Film, FILM } from "./Film";

export const RemotionRoot: React.FC = () => (
  <Composition id="LiveCanvas" component={Film} durationInFrames={FILM.frames} fps={FILM.fps} width={1200} height={830} />
);
