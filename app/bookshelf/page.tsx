import { CloudBookshelf } from "@/components/cloud-bookshelf";
import { AmbientWallpaper } from "@/components/ambient-wallpaper";
export default function BookshelfPage() {
  return <main className="cloud-library-page"><AmbientWallpaper variant="bookshelf" /><CloudBookshelf /></main>;
}
