import "@/components/home/home.css";
import Nav from "@/components/home/Nav";
import Hero from "@/components/home/Hero";
import Tricks from "@/components/home/Tricks";
import How from "@/components/home/How";
import Fuses from "@/components/home/Fuses";
import Record from "@/components/home/Record";
import Designers from "@/components/home/Designers";
import Build from "@/components/home/Build";
import Founders from "@/components/home/Founders";
import Footer from "@/components/home/Footer";
import { LangKeyed } from "@/lib/i18n";

/**
 * The landing page. One rule runs through all of it: current only flows where every fuse holds. Lime marks current
 * going through (and the one action that matters on a screen), red marks a fuse that blew, and everything else is
 * black, white and grey.
 */
export default function Home() {
  return (
    <div className="home">
      <LangKeyed>
        <Nav />
        <main id="main">
          <Hero />
          <Tricks />
          <How />
          <Fuses />
          <Record />
          <Designers />
          <Build />
          <Founders />
        </main>
        <Footer />
      </LangKeyed>
    </div>
  );
}
