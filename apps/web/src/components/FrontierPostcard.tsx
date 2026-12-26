import presidentPiece from "virtual:president-piece";
import { assetUrl } from "../resource-media.ts";
import { BoxArt } from "./DuskCover.tsx";

export function FrontierPostcard({ oripathy }: { oripathy: boolean }) {
  return (
    <figure className="open-box" aria-hidden="true">
      <div className="display-lid">
        <BoxArt />
      </div>
      {["role-1231", "role-1232", "role-1271"].map((role, i) => (
        <img
          className={"deal-card deal-" + i}
          key={role}
          src={assetUrl("/assets/" + role + ".webp")}
          alt=""
        />
      ))}
      <img
        className="model-city"
        src={assetUrl("/assets/city-model-" + (oripathy ? 0 : 1) + ".svg")}
        alt=""
      />
      <img className="model-president" src={presidentPiece} alt="" />
      <img
        className="model-cash"
        src={assetUrl("/assets/resource-cash.webp")}
        alt=""
      />
    </figure>
  );
}
