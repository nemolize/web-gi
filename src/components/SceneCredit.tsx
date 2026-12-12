import { MESH_SCENE_CREDITS } from "@/gi/mesh-models";
import { isMeshScene, type SelectableScene } from "@/gi/scene";

export const SceneCredit = ({
  presentedScene,
}: {
  readonly presentedScene: SelectableScene | null;
}) => {
  if (presentedScene === null || !isMeshScene(presentedScene)) return null;
  const credit = MESH_SCENE_CREDITS[presentedScene];
  if (credit === undefined) return null;

  return (
    <p className="text-xs text-neutral-400" data-testid="scene-credit">
      {credit.text}
      {credit.licence !== undefined && (
        <>
          {" "}
          <a className="underline" href={credit.licence.url}>
            {credit.licence.name}
          </a>
        </>
      )}
      {credit.source !== undefined && (
        <>
          {". "}
          <a className="underline" href={credit.source.url}>
            {credit.source.name}
          </a>
        </>
      )}
    </p>
  );
};
