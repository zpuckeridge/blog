import Age from "@/components/age";
import BackLink from "@/components/back-link";
import BooksPreview from "@/components/books-preview";
import CreditsPreview from "@/components/credits-preview";
import ImageWithDetails from "@/components/image-with-details";
import LinkWithIcon from "@/components/link-with-icon";
import MoviesPreview from "@/components/movies-preview";
import type { Book, Credit, Movie } from "@/interfaces/content-item";

interface AboutPageProps {
  books: Book[];
  credits: Credit[];
  movies: Movie[];
}

const AboutPage = ({ books, movies, credits }: AboutPageProps) => (
  <div className="mx-auto flex max-w-lg flex-col gap-4 px-6 pb-20">
    <div className="flex flex-col gap-y-20 text-sm">
      <div className="space-y-10">
        <div className="space-y-2 text-sm">
          <h1 className="font-redaction text-black text-xl dark:text-white">
            About
          </h1>

          <p>
            I&apos;m a <Age /> year old{" "}
            <LinkWithIcon href="https://1689londonbaptistconfession.com/">
              Reformed Baptist
            </LinkWithIcon>
            , born and raised in{" "}
            <LinkWithIcon href="https://maps.app.goo.gl/BikC7wpFxkio2f7A8">
              Australia
            </LinkWithIcon>
            . I&apos;ve loved computers since I was a kid, from video games to
            pulling apart old machines to see how they worked. After high school
            I spent about nine months studying a dual degree in Psychology and
            Criminology with the intention of becoming a Police Officer or
            working with the Australian Federal Police.
          </p>

          <div className="mx-auto flex gap-4 py-4">
            <ImageWithDetails
              alt="Somewhere in the middle of the United States"
              author="Zacchary Puckeridge"
              location="Somewhere, USA"
              name="Somewhere in the middle of the United States"
              src="/roadtrip/P1011152_t1mdns.avif"
            />

            <ImageWithDetails
              alt="Grand Canyon lookout, Arizona, United States"
              author="Zacchary Puckeridge"
              location="Arizona, USA"
              name="Grand Canyon Lookout"
              src="/roadtrip/P1011435_hgzmov-480.avif"
            />
          </div>

          <p>
            I couldn&apos;t quite hack it (I hated it truthfully, screw stats
            :p) so I left university and travelled to the{" "}
            <LinkWithIcon href="https://maps.app.goo.gl/7c5H8i3cnLwPFmKq9">
              United States
            </LinkWithIcon>{" "}
            for about three months to work as a counsellor at{" "}
            <LinkWithIcon href="https://www.camphighroad.org/">
              Camp Highroad
            </LinkWithIcon>
            , a Methodist summer camp, with my mate Jaydan Holmes. We met a lot
            of wonderful people along the way, and he ended up marrying one of
            them! We finished the trip by driving across the country from{" "}
            <LinkWithIcon href="https://maps.app.goo.gl/hSzzFMENPnHd4AXv6">
              Loudoun County, Virginia
            </LinkWithIcon>{" "}
            to{" "}
            <LinkWithIcon href="https://maps.app.goo.gl/NM2AVWxE4wpJswuw5">
              Los Angeles, California
            </LinkWithIcon>
            .
          </p>
          <div className="mx-auto flex gap-4 py-4">
            <ImageWithDetails
              alt="On the road in Colorado"
              author="Zacchary Puckeridge"
              location="Colorado, USA"
              name="On the road in Colorado"
              src="/roadtrip/P1011186_qkrix9.avif"
            />

            <ImageWithDetails
              alt="Utah Lookout"
              author="Zacchary Puckeridge"
              location="Utah, USA"
              name="Utah Lookout"
              src="/roadtrip/P1011212_xh4oep-480.avif"
            />
          </div>
          <p>
            When I got home, I landed a technical support job at a small web
            hosting company called{" "}
            <LinkWithIcon href="https://conetix.com.au/">Conetix</LinkWithIcon>,
            thanks to Jaydan&apos;s brother Dan. That&apos;s where my interest
            in web development and self-hosting really took off. I got into
            Proxmox, Docker, Kubernetes and more, and I loved using open-source
            software to build and host my own applications. After that I spent a
            year as a junior cloud engineer at{" "}
            <LinkWithIcon href="https://devdemand.co/">
              Dev Demand Co
            </LinkWithIcon>{" "}
            with Dan Holmes, where I helped with Kubernetes deployments and
            client projects.
          </p>
          <p>
            In 2021 I moved to an animation studio as a systems administrator
            for{" "}
            <LinkWithIcon href="https://www.pixelzoo.com.au">
              Pixel Zoo
            </LinkWithIcon>
            . I supported around 200 staff, both in the studio and remote,
            rolled out major network and hardware upgrades, and built a CephFS
            storage cluster of about 500TB. I also kept the render farms running
            so the studio could hit its deadlines. Lots of fun!
          </p>
          <p>
            From there I joined{" "}
            <LinkWithIcon href="https://www.rsp.com.au">
              Rising Sun Pictures
            </LinkWithIcon>{" "}
            as an IT administrator for its new Brisbane office. I helped build
            the office from scratch and looked after its hardware, networks and
            users while the team grew from 12 to 65 people in about a year or
            two.
          </p>
          <p>
            Since 2024 I&apos;ve been the IT Operations Lead at{" "}
            <LinkWithIcon href="https://starcompass.com.au/">
              Star Compass
            </LinkWithIcon>
            , a disability support service. On the side I run{" "}
            <LinkWithIcon href="https://obambulo.studio/">
              obambulo studio
            </LinkWithIcon>
            , a small web studio that handles design, development and hosting
            for clients, along with video and media work for churches. Most of
            what I build now uses JavaScript, Astro and Tailwind CSS, hosted on
            Cloudflare.
          </p>
        </div>

        <BooksPreview books={books} />

        <MoviesPreview movies={movies} />

        <CreditsPreview credits={credits} />
      </div>

      <BackLink href="/">../</BackLink>
    </div>
  </div>
);

export default AboutPage;
