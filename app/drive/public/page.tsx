import { Suspense } from "react";
import { DriveExplorer } from "../drive-explorer";

export default function PublicDrive() {
  return <Suspense fallback={<main className="file-drive" role="status">正在打开共享网盘…</main>}>
    <DriveExplorer scope="public" />
  </Suspense>;
}
