import { SiteNav } from "@/components/SiteNav";
import { Carousel } from "@/components/Carousel";
import { SiteFooter } from "@/components/SiteFooter";
import { HomeSections } from "@/components/HomeSections";

export default function Home() {
  return (
    <div id="home">
      <SiteNav />
      <main>
        <Carousel />
        <HomeSections />
      </main>
      <SiteFooter />
    </div>
  );
}
