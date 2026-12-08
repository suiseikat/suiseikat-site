import { Suspense } from "react";
import { DriveExplorer } from "./drive-explorer";

export default function DrivePage() {
  return <Suspense fallback={<main className="file-drive" role="status">正在打开网盘…</main>}>
    <DriveExplorer scope="private" />
  </Suspense>;
}
