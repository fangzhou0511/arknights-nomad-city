import { assetUrl, optionalAssetUrl } from "../resource-media.ts";
import { entrepreneurPresentation } from "../entrepreneur.ts";

export function EntrepreneurPortrait({
  player,
  variant = "avatar",
  className = "",
}: {
  player: Parameters<typeof entrepreneurPresentation>[0];
  variant?: "avatar" | "portrait" | "bust";
  className?: string;
}) {
  const art = entrepreneurPresentation(player);
  const label = art.identity ? art.name : "本席企业家";
  // The fifth identity uses its printed silhouette, without borrowing a founder's face.
  return art.silhouette ? (
    <svg
      className={`${className} entrepreneur-image`}
      data-entrepreneur={art.id}
      viewBox={variant === "avatar" ? "520 80 560 560" : "150 100 1050 720"}
      preserveAspectRatio="xMidYMin slice"
      role="img"
      aria-label={label}
    >
      <image href={assetUrl(art[variant])} width="1200" height="1700" />
    </svg>
  ) : (
    <img
      className={`${className} entrepreneur-image`}
      data-entrepreneur={art.id}
      key={art[variant]}
      src={optionalAssetUrl(art[variant], art.fallback)}
      onError={(event) => {
        if (!art.fallback) return;
        const fallback = assetUrl(art.fallback);
        if (event.currentTarget.getAttribute("src") !== fallback)
          event.currentTarget.src = fallback;
      }}
      alt={label}
      draggable={false}
    />
  );
}
