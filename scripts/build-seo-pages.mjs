// Write the website's topic pages, language landing pages and sitemap into site/.
//
//   node scripts/build-seo-pages.mjs
//
// The home page can only rank for the brand name: one page cannot answer
// "floor plan maker", "kitchen planner" and "AI home design" at once. Each
// topic gets its own page with its own title, text, pictures and questions,
// and each topic page exists in English, German, French and Spanish, because
// nobody searching "Grundriss erstellen" is shown an English page.
//
//   English   /<slug>/            home page: site/index.html (hand-written)
//   German    /de/<slug>/         home page: /de/  (written here)
//   French    /fr/<slug>/         home page: /fr/
//   Spanish   /es/<slug>/         home page: /es/
//
// Slugs are translated too: they are the words people type in that language.
// The four versions of a page name each other with hreflang links, and
// site/index.html carries the same four links for the home pages by hand, so
// a language added here has to be added there as well.
//
// The output is committed (the Pages build only copies site/), so run this
// after editing TOPICS and commit both.
//
// Everything said here has to stay true of the app: prices in points come from
// workers/design-sync/src/points.ts, the Pro list from the Play listing. The
// translations take their vocabulary from docs/PLAY_STORE_LISTING.txt (the
// de-DE, fr-FR and es-ES blocks), so the site and the store use the same words.
// A translation never says more than the English page it translates.

import { guides, guideContent, topicExample, guideLinks } from './search-guides.mjs';
import { roomStarter } from './starter-widget.mjs';
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { FLOOR_PLANS, FLOOR_PLANS_HUB, FLOOR_PLANS_PATH, FLOOR_PLANS_DRAFT, DRAFT_PLACEHOLDER, floorPlanProblems } from './floor-plans-data.mjs';
import { COMPARE_CHECKED, COMPARE_PATH, OURS, ROWS, RIVALS, rivalPath } from './compare-data.mjs';
import { KITCHEN_HUB, KITCHEN_LAYOUTS, KITCHEN_CODES, KITCHEN_UI, KITCHEN_ALT, KITCHEN_LAYOUTS_DRAFT, kitchenLayoutProblems, kitchenLayoutWarnings } from './kitchen-layouts-data.mjs';

const root = resolve(import.meta.dirname, '..');
const site = resolve(root, 'site');
const ORIGIN = 'https://homedesignerapp.com';
const PLAY = 'https://play.google.com/store/apps/details?id=com.homedesigner.app';
const COPYRIGHT_YEAR = 2026;

/**
 * The languages, English first (it is also hreflang's x-default).
 * `dir` is the URL prefix, `hl` the Play Store language, `home` the landing
 * page (English has none here: its home page is site/index.html). `play` is
 * the wording of Google's badge in that language; `playShort` is the header
 * button, where the translated wording is too wide to sit beside six links.
 */
const LANGS = {
  en: {
    name: 'English',
    dir: '',
    hl: '',
    colon: ':',
    ui: {
      play: 'Get it on Google Play',
      playShort: 'Get it on Google Play',
      playAria: 'Get HomeDesigner on Google Play',
      appStore: 'Download on the App Store',
      appStoreAria: 'Download HomeDesigner on the App Store',
      openApp: 'Open web app',
      tryIt: 'Try it in your browser →',
      howKicker: 'How it works',
      howTitle: 'Four steps',
      faqKicker: 'Questions',
      faqTitle: 'Good to know',
      more: 'More in HomeDesigner',
      getTitle: 'Start designing for free',
      getText: 'Get HomeDesigner on the App Store or Google Play, or open the full web app in your browser. No sign-up needed to start.',
      getButton: 'Open the web app →',
      privacy: 'Privacy policy',
      terms: 'Terms',
      language: 'Language',
    },
  },
  de: {
    name: 'Deutsch',
    dir: '/de',
    hl: 'de',
    ogLocale: 'de_DE',
    colon: ':',
    ui: {
      play: 'Jetzt bei Google Play',
      playShort: 'Google Play',
      playAria: 'HomeDesigner bei Google Play laden',
      appStore: 'Laden im App Store',
      appStoreAria: 'HomeDesigner im App Store laden',
      openApp: 'Web-App öffnen',
      tryIt: 'Im Browser ausprobieren →',
      howKicker: 'So funktioniert’s',
      howTitle: 'In vier Schritten',
      faqKicker: 'Fragen',
      faqTitle: 'Gut zu wissen',
      more: 'Mehr in HomeDesigner',
      getTitle: 'Jetzt kostenlos planen',
      getText: 'Lade HomeDesigner im App Store oder bei Google Play oder öffne die vollständige Web-App im Browser. Zum Start ist keine Anmeldung nötig.',
      getButton: 'Web-App öffnen →',
      privacy: 'Datenschutz',
      terms: 'Nutzungsbedingungen',
      language: 'Sprache',
    },
    home: {
      title: 'HomeDesigner — Grundriss-Planer & 3D-Hausplaner kostenlos',
      description:
        'Grundriss maßstabsgetreu zeichnen, jeden Raum einrichten, die Küche planen und in 3D durchs Haus gehen. Mit KI-Grundriss. Kostenlos für Android und im Browser.',
      h1: ['Plane dein Traumhaus', 'in 2D & 3D'],
      sub: 'Ein kostenloser Grundriss-Planer und 3D-Hausplaner. Zeichne in wenigen Minuten einen Plan, richte ihn ein, plane die Küche und geh durch das Ergebnis, auf dem Handy oder direkt hier im Browser.',
      kicker: 'Das kannst du damit machen',
      heading: 'Planen, einrichten, rendern',
      aiLink: 'KI-Grundriss: Haus beschreiben, bearbeitbaren Plan erhalten →',
    },
  },
  fr: {
    name: 'Français',
    dir: '/fr',
    hl: 'fr',
    ogLocale: 'fr_FR',
    colon: ' :',
    ui: {
      play: 'Disponible sur Google Play',
      playShort: 'Google Play',
      playAria: 'Télécharger HomeDesigner sur Google Play',
      appStore: 'Télécharger dans l’App Store',
      appStoreAria: 'Télécharger HomeDesigner dans l’App Store',
      openApp: 'Ouvrir l’appli web',
      tryIt: 'Essayer dans le navigateur →',
      howKicker: 'Comment ça marche',
      howTitle: 'Quatre étapes',
      faqKicker: 'Questions',
      faqTitle: 'Bon à savoir',
      more: 'À découvrir aussi dans HomeDesigner',
      getTitle: 'Commencez gratuitement',
      getText: 'Téléchargez HomeDesigner dans l’App Store ou sur Google Play, ou ouvrez l’appli web complète dans votre navigateur. Aucune inscription nécessaire pour commencer.',
      getButton: 'Ouvrir l’appli web →',
      privacy: 'Confidentialité',
      terms: 'Conditions d’utilisation',
      language: 'Langue',
    },
    home: {
      title: 'HomeDesigner — plan de maison gratuit et architecture 3D',
      description:
        'Dessinez vos plans à l’échelle, meublez chaque pièce, aménagez la cuisine et visitez votre maison en 3D. Plans et rendus IA. Gratuit sur Android et en ligne.',
      h1: ['Concevez la maison de vos rêves', 'en 2D et en 3D'],
      sub: 'Un créateur de plans de maison et une appli d’architecture 3D, gratuits. Dessinez un plan en quelques minutes, meublez-le, aménagez la cuisine et visitez le résultat, sur votre téléphone ou ici même dans votre navigateur.',
      kicker: 'Ce que vous pouvez faire',
      heading: 'Dessinez, meublez, visualisez',
      aiLink: 'Plan de maison par IA : décrivez votre maison, obtenez un plan modifiable →',
    },
  },
  es: {
    name: 'Español',
    dir: '/es',
    hl: 'es',
    ogLocale: 'es_ES',
    colon: ':',
    ui: {
      play: 'Disponible en Google Play',
      playShort: 'Google Play',
      playAria: 'Descargar HomeDesigner en Google Play',
      appStore: 'Descargar en el App Store',
      appStoreAria: 'Descargar HomeDesigner en el App Store',
      openApp: 'Abrir la app web',
      tryIt: 'Pruébalo en el navegador →',
      howKicker: 'Cómo funciona',
      howTitle: 'Cuatro pasos',
      faqKicker: 'Preguntas',
      faqTitle: 'Conviene saberlo',
      more: 'Más en HomeDesigner',
      getTitle: 'Empieza a diseñar gratis',
      getText: 'Descarga HomeDesigner en el App Store o en Google Play, o abre la app web completa en tu navegador. No hace falta registrarse para empezar.',
      getButton: 'Abrir la app web →',
      privacy: 'Política de privacidad',
      terms: 'Términos',
      language: 'Idioma',
    },
    home: {
      title: 'HomeDesigner — planos de casas gratis y diseño en 3D',
      description:
        'Dibuja planos a escala, amuebla cada habitación, planifica la cocina y recorre tu casa en 3D. Con planos y renders con IA. Gratis en Android y en tu navegador.',
      h1: ['Diseña la casa de tus sueños', 'en 2D y 3D'],
      sub: 'Un creador de planos y una app de diseño de casas en 3D, gratis. Dibuja un plano en minutos, amuéblalo, planifica la cocina y recorre el resultado, en tu teléfono o aquí mismo en el navegador.',
      kicker: 'Qué puedes hacer',
      heading: 'Dibuja, amuebla, renderiza',
      aiLink: 'Planos con IA: describe tu casa y obtén un plano editable →',
    },
  },
};
const CODES = Object.keys(LANGS);

/**
 * Languages that have single landing pages (LANDINGS below) but no topic pages
 * and no home page. They stay out of LANGS on purpose: everything that loops
 * over CODES expects a full translation of TOPICS. `htmlLang` is the page's
 * lang attribute and its own hreflang; `home` is where the logo goes.
 */
const LANDING_LOCALES = {
  'pt-BR': {
    name: 'Português (Brasil)',
    hl: 'pt-BR',
    // Google's own Portuguese badge (play.google.com/intl/en_us/badges, pt-br generic), cropped to the artwork.
    badge: { src: '/assets/google-play-badge-pt.png', w: 737, h: 219 },
    ogLocale: 'pt_BR',
    ui: {
      play: 'Disponível no Google Play',
      playShort: 'Google Play',
      playAria: 'Baixar o HomeDesigner no Google Play',
      appStore: 'Baixar na App Store',
      appStoreAria: 'Baixar o HomeDesigner na App Store',
      openApp: 'Abrir o app web',
      getTitle: 'Comece a projetar grátis',
      getText: 'Baixe o HomeDesigner na App Store ou no Google Play, ou abra o app web completo no seu navegador.',
      getButton: 'Abrir o app web →',
      how: 'Como funciona',
      privacy: 'Política de privacidade',
      terms: 'Termos',
      language: 'Idioma',
    },
  },
};
const locale = (code) => LANGS[code] ?? LANDING_LOCALES[code];

/**
 * Nav and footer order. The pictures belong to the topic, the words to the
 * language: `shots` pairs up with each language's `rows` by position. `nav` is
 * the short label; `card` is the [title, text, picture alt] of the topic's card
 * on that language's landing page (the English cards are in site/index.html).
 */
const TOPICS = [
  {
    hero: { src: 'plan-2d.webp', w: 1280, h: 823 },
    shots: [
      { src: 'phone-2-plan2d.webp', w: 720, h: 1560, phone: true },
      { src: 'house-3d.webp', w: 1101, h: 782 },
    ],
    cardImg: { src: 'plan-2d.webp', w: 1280, h: 823 },
    en: {
      slug: 'floor-plan-maker',
      nav: 'Floor plans',
      title: 'Free Floor Plan Maker & Creator — Draw to Scale | HomeDesigner',
      description:
        'Floor plan creator: draw a house plan to scale. Type exact lengths, add doors and windows, import a PDF or photo, and see it in 3D. Free on Android and web.',
      h1: ['Free floor plan maker', 'for house plans to scale'],
      sub: 'Sketch walls with your finger or mouse, type the exact length, and HomeDesigner works out the rooms and their areas. No drawing experience needed.',
      heroAlt: 'A furnished house floor plan with room names, areas and dimensions in the HomeDesigner editor',
      kicker: 'Floor plan creator',
      heading: 'From a rough sketch to a plan you can hand to a builder',
      lead: 'HomeDesigner is a floor plan app for homeowners, renovators and anyone arranging a room before buying furniture. The same plan opens on your phone and in the browser.',
      rows: [
        {
          alt: 'Drawing a floor plan on a phone with live dimensions',
          h: 'Draw walls that snap into place',
          p: 'Walls snap to the grid and to each other, so corners close cleanly. Rooms are detected as soon as the walls meet, with the area shown in square metres or square feet.',
          list: [
            ['Exact measurements', 'type a length or drag a corner, in metric or imperial'],
            ['Doors, windows and openings', 'in several styles, placed on any wall'],
            ['Room names and areas', 'labelled automatically as you draw'],
          ],
        },
        {
          alt: 'The same floor plan shown as a 3D house with furniture',
          h: 'Import a plan you already have',
          p: 'Bring in a PDF, a photo of a paper plan or a DXF file, set the scale with one known measurement, and trace over it. Then switch to 3D to check that the layout works.',
          list: [
            ['PDF, image and DXF import', 'with automatic wall tracing for clean drawings'],
            ['Several storeys', 'stack floors and connect them with stairs (Pro)'],
            ['Export', 'PNG for free, PDF plan packs with areas and schedules in Pro'],
          ],
        },
      ],
      steps: [
        ['Start a project', 'Open a blank plan or one of the furnished sample homes.'],
        ['Draw the walls', 'Tap to place corners. Type a length when it has to be exact.'],
        ['Add doors and windows', 'Drop them on a wall and slide them into position.'],
        ['Furnish and check in 3D', 'Place furniture to scale, then walk through the result.'],
      ],
      faq: [
        ['Is the floor plan maker free?', 'Yes. You can draw, furnish and view plans in 3D for free, on Android and in the web app. On the web, free 3D lasts 3 minutes. HomeDesigner Pro adds several storeys, the complete catalog, PDF export, watermark-free images, and lets you keep as many projects as you like.'],
        ['Can I draw a floor plan to scale?', 'Yes. Every wall has a real length. Type the measurement you want, or drag and read the live dimension. Areas are calculated for each room.'],
        ['Can I use it on a computer?', 'Yes. The web app runs in the browser with nothing to install, and it is the same editor as the Android app.'],
        ['Can I turn an existing plan into an editable one?', 'Yes. Import a PDF, image or DXF, set the scale from one measurement, and trace the walls. Clean drawings can be traced automatically.'],
      ],
    },
    de: {
      slug: 'grundriss-erstellen',
      nav: 'Grundriss',
      title: 'Grundriss erstellen & zeichnen — kostenlos | HomeDesigner',
      description:
        'Grundriss kostenlos und maßstabsgetreu zeichnen: exakte Längen eintippen, Türen und Fenster setzen, PDF oder Foto importieren und den Plan in 3D ansehen.',
      h1: ['Grundriss erstellen', 'kostenlos und maßstabsgetreu'],
      sub: 'Zeichne Wände mit dem Finger oder der Maus, tippe die exakte Länge ein, und HomeDesigner berechnet die Räume und ihre Flächen. Ganz ohne Vorkenntnisse.',
      heroAlt: 'Eingerichteter Grundriss eines Hauses mit Raumnamen, Flächen und Maßen im HomeDesigner-Editor',
      kicker: 'Grundriss-Planer',
      heading: 'Von der ersten Skizze zum Plan für den Handwerker',
      lead: 'HomeDesigner ist eine Grundriss-App für Hausbesitzer, für Renovierungen und für alle, die ein Zimmer planen wollen, bevor sie Möbel kaufen. Derselbe Plan lässt sich auf dem Handy und im Browser öffnen.',
      rows: [
        {
          alt: 'Grundriss zeichnen auf dem Handy mit mitlaufenden Maßen',
          h: 'Wände, die von selbst einrasten',
          p: 'Wände rasten am Raster und aneinander ein, sodass Ecken sauber schließen. Sobald sich die Wände treffen, wird der Raum erkannt und seine Fläche in Quadratmetern oder Quadratfuß angezeigt.',
          list: [
            ['Exakte Maße', 'Länge eintippen oder Ecke ziehen, metrisch oder imperial'],
            ['Türen, Fenster und Durchgänge', 'in mehreren Stilen, an jeder Wand platzierbar'],
            ['Raumnamen und Flächen', 'werden beim Zeichnen automatisch beschriftet'],
          ],
        },
        {
          alt: 'Derselbe Grundriss als 3D-Haus mit Möbeln',
          h: 'Vorhandenen Plan importieren',
          p: 'Lade ein PDF, das Foto eines Papierplans oder eine DXF-Datei, lege den Maßstab über ein bekanntes Maß fest und zeichne den Plan nach. Danach prüfst du in 3D, ob die Aufteilung funktioniert.',
          list: [
            ['PDF-, Bild- und DXF-Import', 'saubere Zeichnungen werden automatisch nachgezeichnet'],
            ['Mehrere Etagen', 'Geschosse übereinanderlegen und mit Treppen verbinden (Pro)'],
            ['Export', 'PNG kostenlos, PDF-Planmappen mit Flächen und Listen in Pro'],
          ],
        },
      ],
      steps: [
        ['Projekt starten', 'Öffne einen leeren Plan oder eines der eingerichteten Beispielhäuser.'],
        ['Wände zeichnen', 'Tippe, um Ecken zu setzen. Gib die Länge ein, wenn es exakt sein muss.'],
        ['Türen und Fenster einsetzen', 'Setze sie auf eine Wand und schiebe sie an die richtige Stelle.'],
        ['Einrichten und in 3D prüfen', 'Stelle Möbel maßstabsgetreu auf und geh dann durch das Ergebnis.'],
      ],
      faq: [
        ['Ist der Grundriss-Planer kostenlos?', 'Ja. Zeichnen, Einrichten und die 3D-Ansicht sind kostenlos, in der Android-App und in der Web-App. Im Browser ist 3D 3 Minuten lang kostenlos. HomeDesigner Pro bietet zusätzlich mehrere Etagen, den kompletten Katalog, PDF-Export, Bilder ohne Wasserzeichen und unbegrenzt viele gespeicherte Projekte.'],
        ['Kann ich einen Grundriss maßstabsgetreu zeichnen?', 'Ja. Jede Wand hat eine echte Länge. Tippe das gewünschte Maß ein oder ziehe die Wand und lies das mitlaufende Maß ab. Die Fläche wird für jeden Raum berechnet.'],
        ['Kann ich den Grundriss am Computer erstellen?', 'Ja. Die Web-App läuft im Browser, ohne Installation, und ist derselbe Editor wie in der Android-App.'],
        ['Kann ich einen vorhandenen Plan bearbeitbar machen?', 'Ja. Importiere ein PDF, ein Bild oder eine DXF-Datei, lege den Maßstab über ein Maß fest und zeichne die Wände nach. Saubere Zeichnungen lassen sich automatisch nachzeichnen.'],
      ],
      card: ['Grundriss erstellen', 'Zeichne Hauspläne maßstabsgetreu, importiere ein PDF oder Foto und exportiere das Ergebnis.', 'Grundriss mit Raumnamen und Maßen'],
    },
    fr: {
      slug: 'plan-de-maison',
      nav: 'Plan de maison',
      title: 'Plan de maison gratuit — créez vos plans en ligne | HomeDesigner',
      description:
        'Dessinez un plan de maison à l’échelle en quelques minutes : longueurs exactes, portes et fenêtres, import PDF ou photo, vue 3D. Gratuit sur Android et le web.',
      h1: ['Créez votre plan de maison', 'gratuitement et à l’échelle'],
      sub: 'Tracez les murs au doigt ou à la souris, saisissez la longueur exacte, et HomeDesigner calcule les pièces et leurs surfaces. Aucune expérience du dessin n’est nécessaire.',
      heroAlt: 'Plan de maison meublé avec noms des pièces, surfaces et cotes dans l’éditeur HomeDesigner',
      kicker: 'Créateur de plans de maison',
      heading: 'Du premier croquis au plan à remettre à l’artisan',
      lead: 'HomeDesigner est une appli de plans pour les propriétaires, pour ceux qui rénovent et pour tous ceux qui veulent agencer une pièce avant d’acheter des meubles. Le même plan s’ouvre sur votre téléphone et dans le navigateur.',
      rows: [
        {
          alt: 'Dessin d’un plan sur un téléphone avec les cotes affichées en direct',
          h: 'Des murs qui s’aimantent tout seuls',
          p: 'Les murs s’aimantent à la grille et entre eux, pour des angles bien fermés. Dès que les murs se rejoignent, la pièce est détectée et sa surface s’affiche en mètres carrés ou en pieds carrés.',
          list: [
            ['Mesures exactes', 'saisissez une longueur ou faites glisser un angle, en métrique ou en impérial'],
            ['Portes, fenêtres et ouvertures', 'dans plusieurs styles, sur n’importe quel mur'],
            ['Noms des pièces et surfaces', 'indiqués automatiquement pendant le dessin'],
          ],
        },
        {
          alt: 'Le même plan affiché en maison 3D meublée',
          h: 'Importez un plan existant',
          p: 'Importez un PDF, la photo d’un plan papier ou un fichier DXF, réglez l’échelle à partir d’une mesure connue, puis décalquez-le. Passez ensuite en 3D pour vérifier que l’agencement fonctionne.',
          list: [
            ['Import PDF, image et DXF', 'avec tracé automatique des murs pour les dessins nets'],
            ['Plusieurs étages', 'superposez les niveaux et reliez-les par des escaliers (Pro)'],
            ['Export', 'PNG gratuit, dossiers de plans PDF avec surfaces et nomenclatures dans Pro'],
          ],
        },
      ],
      steps: [
        ['Créez un projet', 'Ouvrez un plan vierge ou l’une des maisons témoins meublées.'],
        ['Tracez les murs', 'Touchez pour poser les angles. Saisissez une longueur quand elle doit être exacte.'],
        ['Ajoutez portes et fenêtres', 'Posez-les sur un mur et faites-les glisser en place.'],
        ['Meublez et vérifiez en 3D', 'Placez les meubles à l’échelle, puis parcourez le résultat.'],
      ],
      faq: [
        ['Le créateur de plans est-il gratuit ?', 'Oui. Vous pouvez dessiner, meubler et voir vos plans en 3D gratuitement, sur Android et dans l’appli web. Sur le web, la 3D est gratuite pendant 3 minutes. HomeDesigner Pro ajoute plusieurs étages, le catalogue complet, l’export PDF, des images sans filigrane et un nombre illimité de projets enregistrés.'],
        ['Puis-je dessiner un plan à l’échelle ?', 'Oui. Chaque mur a une longueur réelle. Saisissez la mesure voulue, ou faites glisser le mur et lisez la cote en direct. La surface de chaque pièce est calculée.'],
        ['Puis-je l’utiliser sur un ordinateur ?', 'Oui. L’appli web fonctionne dans le navigateur, sans rien installer, et c’est le même éditeur que l’appli Android.'],
        ['Puis-je rendre modifiable un plan existant ?', 'Oui. Importez un PDF, une image ou un DXF, réglez l’échelle à partir d’une mesure, puis tracez les murs. Les dessins nets peuvent être tracés automatiquement.'],
      ],
      card: ['Plan de maison', 'Dessinez vos plans à l’échelle, importez un PDF ou une photo et exportez le résultat.', 'Plan avec noms des pièces et cotes'],
    },
    es: {
      slug: 'planos-de-casas',
      nav: 'Planos de casas',
      title: 'Hacer planos de casas gratis — creador de planos | HomeDesigner',
      description:
        'Dibuja un plano a escala en minutos: medidas exactas, puertas y ventanas, importación de PDF o foto y vista 3D. Gratis en Android y en tu navegador.',
      h1: ['Creador de planos gratis', 'para planos de casas a escala'],
      sub: 'Traza las paredes con el dedo o el ratón, escribe la medida exacta y HomeDesigner calcula las habitaciones y sus superficies. No hace falta saber dibujar.',
      heroAlt: 'Plano de una casa amueblada con nombres de habitaciones, superficies y cotas en el editor de HomeDesigner',
      kicker: 'Creador de planos',
      heading: 'Del primer boceto a un plano que puedes entregar al constructor',
      lead: 'HomeDesigner es una app de planos para propietarios, para quien prepara una reforma y para cualquiera que quiera distribuir una habitación antes de comprar muebles. El mismo plano se abre en tu teléfono y en el navegador.',
      rows: [
        {
          alt: 'Dibujo de un plano en un teléfono con las cotas en tiempo real',
          h: 'Paredes que encajan solas',
          p: 'Las paredes se ajustan a la cuadrícula y entre sí, de modo que las esquinas cierran limpias. En cuanto las paredes se unen, se detecta la habitación y se muestra su superficie en metros cuadrados o pies cuadrados.',
          list: [
            ['Medidas exactas', 'escribe una longitud o arrastra una esquina, en sistema métrico o imperial'],
            ['Puertas, ventanas y huecos', 'en varios estilos, en cualquier pared'],
            ['Nombres y superficies de las habitaciones', 'se rotulan automáticamente mientras dibujas'],
          ],
        },
        {
          alt: 'El mismo plano convertido en una casa 3D con muebles',
          h: 'Importa un plano que ya tengas',
          p: 'Carga un PDF, la foto de un plano en papel o un archivo DXF, fija la escala con una medida conocida y cálcalo. Después pasa al 3D para comprobar que la distribución funciona.',
          list: [
            ['Importación de PDF, imagen y DXF', 'con trazado automático de paredes en dibujos limpios'],
            ['Varias plantas', 'apila niveles y conéctalos con escaleras (Pro)'],
            ['Exportación', 'PNG gratis; en Pro, dosieres de planos en PDF con superficies y listados'],
          ],
        },
      ],
      steps: [
        ['Crea un proyecto', 'Abre un plano en blanco o una de las casas de ejemplo amuebladas.'],
        ['Dibuja las paredes', 'Toca para colocar las esquinas. Escribe la longitud cuando tenga que ser exacta.'],
        ['Añade puertas y ventanas', 'Suéltalas sobre una pared y deslízalas hasta su sitio.'],
        ['Amuebla y revisa en 3D', 'Coloca los muebles a escala y recorre el resultado.'],
      ],
      faq: [
        ['¿El creador de planos es gratis?', 'Sí. Puedes dibujar, amueblar y ver los planos en 3D gratis, en Android y en la app web. En la web, el 3D gratis dura 3 minutos. HomeDesigner Pro añade varias plantas, el catálogo completo, la exportación en PDF, imágenes sin marca de agua y proyectos guardados ilimitados.'],
        ['¿Puedo dibujar un plano a escala?', 'Sí. Cada pared tiene una longitud real. Escribe la medida que quieras, o arrastra y lee la cota en tiempo real. La superficie se calcula para cada habitación.'],
        ['¿Puedo usarlo en un ordenador?', 'Sí. La app web funciona en el navegador sin instalar nada, y es el mismo editor que la app de Android.'],
        ['¿Puedo convertir un plano existente en uno editable?', 'Sí. Importa un PDF, una imagen o un DXF, fija la escala con una medida y traza las paredes. Los dibujos limpios se pueden trazar automáticamente.'],
      ],
      card: ['Planos de casas', 'Dibuja planos a escala, importa un PDF o una foto y exporta el resultado.', 'Plano con nombres de habitaciones y cotas'],
    },
  },
  {
    hero: { src: 'house-3d.webp', w: 1101, h: 782 },
    shots: [
      { src: 'interior-3d.webp', w: 981, h: 782 },
      { src: 'phone-3-view3d.webp', w: 720, h: 1560, phone: true },
    ],
    cardImg: { src: 'house-3d.webp', w: 1101, h: 782 },
    en: {
      slug: '3d-home-design',
      nav: '3D design',
      title: '3D Home Design App — Walk Through Your House Plan | HomeDesigner',
      description:
        'Turn a floor plan into a 3D house in one tap. Furnish every room, change floors and wall colours, set the sunlight and walk through it. Free on Android and web.',
      h1: ['3D home design', 'you can walk through'],
      sub: 'Every wall, door and piece of furniture you place in the plan appears in 3D straight away. Look at the house from above like a dollhouse, or step inside.',
      heroAlt: 'A furnished single-storey house in 3D with a deck, parasol and garden',
      kicker: 'House design in 3D',
      heading: 'See the home before you build or buy',
      lead: 'A plan tells you whether things fit. 3D tells you whether they feel right: how far the sofa is from the window, where the light falls in the afternoon, what the kitchen looks like from the dining table.',
      rows: [
        {
          alt: 'Interior 3D view of a living room with a sofa, rug and daylight through the windows',
          h: 'Furnish and decorate every room',
          p: 'Choose from living room, bedroom, kitchen, bathroom, office, lighting and garden furniture. Resize and rotate each piece, and change wall colours, floors and materials.',
          list: [
            ['Real 3D furniture', 'with more models added from the cloud'],
            ['Floors and walls', 'wood, tile, stone, concrete, paint and more'],
            ['Sunlight', 'set the time of day and see the light and shadows change'],
          ],
        },
        {
          alt: '3D view of a house on a phone',
          h: 'One tap from plan to 3D',
          p: 'There is nothing to convert or wait for. Switch between the 2D plan and the 3D view whenever you like, on a phone, a tablet or a computer.',
          list: [
            ['Dollhouse and walk-through views', 'see it from above or from inside'],
            ['Roofs, stairs and several storeys', 'for whole-house designs'],
            ['Photo mode', 'save a still image of any view'],
          ],
        },
      ],
      steps: [
        ['Draw or open a plan', 'Start from scratch, import a plan or pick a sample home.'],
        ['Add furniture', 'Drag pieces in from the catalog and arrange them to scale.'],
        ['Switch to 3D', 'Tap the 3D button to see the house built around you.'],
        ['Save a picture', 'Take a photo of the view, or turn it into an AI render.'],
      ],
      faq: [
        ['Is HomeDesigner a free 3D home design app?', 'Yes. Drawing, furnishing and the 3D view are free. On the web, free 3D lasts 3 minutes. Pro removes the watermark from saved images and adds several storeys, the full catalog and PDF export.'],
        ['Does 3D work on my phone?', 'Yes. The Android app picks a quality level that suits the phone, and you can raise or lower it in the settings.'],
        ['Can I design a house with more than one floor?', 'Yes, with Pro. Add upper floors and basements, connect them with stairs, and move between them in 3D.'],
        ['Can I get a realistic picture of my design?', 'Yes. Photo mode saves the 3D view as an image, and the AI render turns that view into a photo-like picture.'],
      ],
    },
    de: {
      slug: '3d-hausplaner',
      nav: '3D-Hausplaner',
      title: '3D-Hausplaner — Haus kostenlos in 3D planen | HomeDesigner',
      description:
        'Aus dem Grundriss wird mit einem Tipp ein 3D-Haus. Räume einrichten, Böden und Wandfarben ändern, Sonnenlicht einstellen und durchs Haus gehen. Kostenlos.',
      h1: ['Haus in 3D planen', 'und gleich hindurchgehen'],
      sub: 'Jede Wand, jede Tür und jedes Möbelstück aus dem Plan erscheint sofort in 3D. Betrachte das Haus von oben wie ein Puppenhaus oder geh einfach hinein.',
      heroAlt: 'Eingerichtetes eingeschossiges Haus in 3D mit Terrasse, Sonnenschirm und Garten',
      kicker: 'Hausplanung in 3D',
      heading: 'Sieh dein Zuhause, bevor du baust oder kaufst',
      lead: 'Ein Plan zeigt, ob alles passt. 3D zeigt, ob es sich richtig anfühlt: wie weit das Sofa vom Fenster entfernt steht, wohin am Nachmittag das Licht fällt, wie die Küche vom Esstisch aus wirkt.',
      rows: [
        {
          alt: 'Innenansicht eines Wohnzimmers in 3D mit Sofa, Teppich und Tageslicht durch die Fenster',
          h: 'Jeden Raum einrichten und gestalten',
          p: 'Wähle Möbel für Wohnzimmer, Schlafzimmer, Küche, Bad und Büro, dazu Leuchten und Gartenmöbel. Skaliere und drehe jedes Stück und ändere Wandfarben, Böden und Materialien.',
          list: [
            ['Echte 3D-Möbel', 'weitere Modelle kommen aus der Cloud dazu'],
            ['Böden und Wände', 'Holz, Fliesen, Stein, Beton, Farbe und mehr'],
            ['Sonnenlicht', 'Tageszeit einstellen und sehen, wie sich Licht und Schatten verändern'],
          ],
        },
        {
          alt: '3D-Ansicht eines Hauses auf dem Handy',
          h: 'Mit einem Tipp vom Plan zu 3D',
          p: 'Nichts muss umgewandelt werden, und du musst auf nichts warten. Wechsle jederzeit zwischen 2D-Plan und 3D-Ansicht, auf dem Handy, dem Tablet oder dem Computer.',
          list: [
            ['Puppenhaus und Rundgang', 'das Haus von oben betrachten oder von innen erleben'],
            ['Dächer, Treppen und mehrere Etagen', 'für die Planung ganzer Häuser'],
            ['Fotomodus', 'ein Standbild von jeder Ansicht speichern'],
          ],
        },
      ],
      steps: [
        ['Plan zeichnen oder öffnen', 'Fang neu an, importiere einen Plan oder wähle ein Beispielhaus.'],
        ['Möbel hinzufügen', 'Zieh Möbel aus dem Katalog in den Plan und stelle sie maßstabsgetreu auf.'],
        ['Zu 3D wechseln', 'Tippe auf die 3D-Schaltfläche, und das Haus steht um dich herum.'],
        ['Bild speichern', 'Mach ein Foto der Ansicht oder verwandle sie in ein KI-Rendering.'],
      ],
      faq: [
        ['Ist HomeDesigner ein kostenloser 3D-Hausplaner?', 'Ja. Zeichnen, Einrichten und die 3D-Ansicht sind kostenlos. Im Browser ist 3D 3 Minuten lang kostenlos. Pro entfernt das Wasserzeichen aus gespeicherten Bildern und bringt mehrere Etagen, den kompletten Katalog und den PDF-Export.'],
        ['Läuft 3D auf meinem Handy?', 'Ja. Die Android-App wählt eine Qualitätsstufe, die zum Handy passt. In den Einstellungen kannst du sie erhöhen oder senken.'],
        ['Kann ich ein Haus mit mehreren Etagen planen?', 'Ja, mit Pro. Füge Obergeschosse und Keller hinzu, verbinde sie mit Treppen und wechsle in 3D zwischen den Etagen.'],
        ['Bekomme ich ein realistisches Bild von meinem Entwurf?', 'Ja. Der Fotomodus speichert die 3D-Ansicht als Bild, und das KI-Rendering macht aus dieser Ansicht ein fotoähnliches Bild.'],
      ],
      card: ['3D-Hausplaner', 'Sieh jeden Raum in 3D, verändere das Licht und geh durch dein Zuhause.', 'Eingerichtetes Haus in 3D'],
    },
    fr: {
      slug: 'maison-3d',
      nav: 'Maison 3D',
      title: 'Plan maison 3D gratuit — appli d’architecture 3D | HomeDesigner',
      description:
        'Transformez un plan en maison 3D d’un seul geste. Meublez chaque pièce, changez sols et couleurs de murs, réglez la lumière du soleil et visitez votre projet.',
      h1: ['Votre maison en 3D', 'à visiter comme si vous y étiez'],
      sub: 'Chaque mur, chaque porte et chaque meuble placé sur le plan apparaît aussitôt en 3D. Regardez la maison d’en haut comme une maquette, ou entrez à l’intérieur.',
      heroAlt: 'Maison de plain-pied meublée en 3D avec terrasse, parasol et jardin',
      kicker: 'Architecture 3D',
      heading: 'Voyez la maison avant de construire ou d’acheter',
      lead: 'Un plan vous dit si tout rentre. La 3D vous dit si l’ensemble vous convient : la distance entre le canapé et la fenêtre, l’endroit où tombe la lumière l’après-midi, l’allure de la cuisine vue depuis la table à manger.',
      rows: [
        {
          alt: 'Vue 3D intérieure d’un salon avec canapé, tapis et lumière du jour par les fenêtres',
          h: 'Meublez et décorez chaque pièce',
          p: 'Choisissez parmi les meubles de salon, de chambre, de cuisine, de salle de bain, de bureau et de jardin, ainsi que les luminaires. Redimensionnez et pivotez chaque objet, changez les couleurs des murs, les sols et les matériaux.',
          list: [
            ['De vrais meubles 3D', 'et de nouveaux modèles ajoutés depuis le cloud'],
            ['Sols et murs', 'bois, carrelage, pierre, béton, peinture et plus'],
            ['Lumière du soleil', 'réglez l’heure de la journée et voyez la lumière et les ombres changer'],
          ],
        },
        {
          alt: 'Vue 3D d’une maison sur un téléphone',
          h: 'Du plan à la 3D en un geste',
          p: 'Rien à convertir, rien à attendre. Passez du plan 2D à la vue 3D quand vous voulez, sur un téléphone, une tablette ou un ordinateur.',
          list: [
            ['Maison de poupée et visite virtuelle', 'regardez la maison d’en haut ou de l’intérieur'],
            ['Toits, escaliers et plusieurs étages', 'pour concevoir une maison entière'],
            ['Mode photo', 'enregistrez une image fixe de n’importe quelle vue'],
          ],
        },
      ],
      steps: [
        ['Dessinez ou ouvrez un plan', 'Partez de zéro, importez un plan ou choisissez une maison témoin.'],
        ['Ajoutez des meubles', 'Faites-les glisser depuis le catalogue et disposez-les à l’échelle.'],
        ['Passez en 3D', 'Touchez le bouton 3D pour voir la maison se dresser autour de vous.'],
        ['Enregistrez une image', 'Prenez une photo de la vue, ou transformez-la en rendu IA.'],
      ],
      faq: [
        ['HomeDesigner est-il une appli de maison 3D gratuite ?', 'Oui. Le dessin, l’ameublement et la vue 3D sont gratuits. Sur le web, la 3D est gratuite pendant 3 minutes. Pro retire le filigrane des images enregistrées et ajoute plusieurs étages, le catalogue complet et l’export PDF.'],
        ['La 3D fonctionne-t-elle sur mon téléphone ?', 'Oui. L’appli Android choisit un niveau de qualité adapté au téléphone, et vous pouvez l’augmenter ou le réduire dans les réglages.'],
        ['Puis-je concevoir une maison à plusieurs niveaux ?', 'Oui, avec Pro. Ajoutez des étages et des sous-sols, reliez-les par des escaliers et passez de l’un à l’autre en 3D.'],
        ['Puis-je obtenir une image réaliste de mon projet ?', 'Oui. Le mode photo enregistre la vue 3D sous forme d’image, et le rendu IA transforme cette vue en image photoréaliste.'],
      ],
      card: ['Maison 3D', 'Voyez chaque pièce en 3D, changez la lumière et parcourez votre maison.', 'Maison meublée en 3D'],
    },
    es: {
      slug: 'diseno-de-casas-3d',
      nav: 'Casas en 3D',
      title: 'Diseño de casas en 3D gratis — recorre tu casa | HomeDesigner',
      description:
        'Convierte un plano en una casa 3D con un toque. Amuebla cada habitación, cambia suelos y colores de pared, ajusta la luz del sol y recorre tu diseño. Gratis.',
      h1: ['Diseño de casas en 3D', 'que puedes recorrer'],
      sub: 'Cada pared, cada puerta y cada mueble que colocas en el plano aparece al instante en 3D. Mira la casa desde arriba como una maqueta, o entra en ella.',
      heroAlt: 'Casa de una planta amueblada en 3D con terraza, sombrilla y jardín',
      kicker: 'Diseño de casas en 3D',
      heading: 'Ve la casa antes de construir o comprar',
      lead: 'Un plano te dice si las cosas caben. El 3D te dice si te convencen: a qué distancia queda el sofá de la ventana, dónde da la luz por la tarde, cómo se ve la cocina desde la mesa del comedor.',
      rows: [
        {
          alt: 'Vista 3D interior de un salón con sofá, alfombra y luz natural por las ventanas',
          h: 'Amuebla y decora cada habitación',
          p: 'Elige entre muebles de salón, dormitorio, cocina, baño, oficina y jardín, además de iluminación. Cambia el tamaño de cada pieza, gírala y cambia los colores de pared, los suelos y los materiales.',
          list: [
            ['Muebles 3D reales', 'con más modelos que se añaden desde la nube'],
            ['Suelos y paredes', 'madera, azulejo, piedra, hormigón, pintura y más'],
            ['Luz del sol', 'ajusta la hora del día y mira cómo cambian la luz y las sombras'],
          ],
        },
        {
          alt: 'Vista 3D de una casa en un teléfono',
          h: 'Del plano al 3D con un toque',
          p: 'No hay nada que convertir ni que esperar. Cambia entre el plano 2D y la vista 3D cuando quieras, en un teléfono, una tableta o un ordenador.',
          list: [
            ['Casa de muñecas y recorrido', 'mira la casa desde arriba o desde dentro'],
            ['Tejados, escaleras y varias plantas', 'para diseñar casas completas'],
            ['Modo foto', 'guarda una imagen fija de cualquier vista'],
          ],
        },
      ],
      steps: [
        ['Dibuja o abre un plano', 'Empieza de cero, importa un plano o elige una casa de ejemplo.'],
        ['Añade muebles', 'Arrástralos desde el catálogo y colócalos a escala.'],
        ['Pasa al 3D', 'Toca el botón 3D para ver la casa levantada a tu alrededor.'],
        ['Guarda una imagen', 'Haz una foto de la vista o conviértela en un render con IA.'],
      ],
      faq: [
        ['¿HomeDesigner es una app gratuita de diseño de casas en 3D?', 'Sí. Dibujar, amueblar y la vista 3D son gratis. En la web, el 3D gratis dura 3 minutos. Pro quita la marca de agua de las imágenes guardadas y añade varias plantas, el catálogo completo y la exportación en PDF.'],
        ['¿El 3D funciona en mi teléfono?', 'Sí. La app de Android elige un nivel de calidad adecuado para el teléfono, y puedes subirlo o bajarlo en los ajustes.'],
        ['¿Puedo diseñar una casa de más de una planta?', 'Sí, con Pro. Añade plantas superiores y sótanos, conéctalos con escaleras y muévete entre ellos en 3D.'],
        ['¿Puedo conseguir una imagen realista de mi diseño?', 'Sí. El modo foto guarda la vista 3D como imagen, y el render con IA convierte esa vista en una imagen fotorrealista.'],
      ],
      card: ['Diseño de casas en 3D', 'Mira cada habitación en 3D, cambia la luz y recorre tu casa.', 'Casa amueblada en 3D'],
    },
  },
  {
    hero: { src: 'kitchen-island.webp', w: 981, h: 782 },
    shots: [
      { src: 'kitchen-navy.webp', w: 981, h: 782 },
      { src: 'kitchen-white.webp', w: 981, h: 782 },
    ],
    cardImg: { src: 'kitchen-island.webp', w: 981, h: 782 },
    en: {
      slug: 'kitchen-planner',
      nav: 'Kitchen planner',
      title: 'Free Kitchen Designer & 3D Kitchen Planner | HomeDesigner',
      description:
        'Use our free kitchen designer online. Open a U-shaped, L-shaped or galley kitchen, resize the cabinets and move appliances in 3D. No download or sign-up.',
      h1: ['Free kitchen designer', 'See your layout in 3D'],
      sub: 'Try a U-shaped kitchen with corner cupboards, a built-in fridge and a microwave stacked above the oven. Move the cabinets and export a plan with dimensions and outlet positions. No sign-up needed.',
      more: ['Free 3D kitchen planner', 'Edit a U-shaped, L-shaped or galley kitchen with cabinets and appliances already in place.'],
      starter: 'u-shaped-kitchen',
      heroAlt: 'U-shaped kitchen with green base cabinets, marble worktops and LED lighting under the upper cabinets',
      kicker: '3D kitchen planner',
      heading: 'Every unit of a fitted kitchen, to scale',
      lead: 'The kitchen planner is part of HomeDesigner, so your kitchen sits inside the real room, with its doors, windows and the dining table next to it.',
      rows: [
        {
          alt: 'A navy kitchen with a black granite worktop, gas range, hood and wall cupboards',
          h: 'Cabinets, drawers and built-in appliances',
          p: 'Each unit can be resized to the width you need, and swapped for another type without losing its place in the run.',
          list: [
            ['Base units', 'cupboards, drawer units, corner units, sink unit, dishwasher'],
            ['Cooking', 'induction and gas hobs, built-in oven, gas range, extractor hood'],
            ['Tall units', 'integrated fridge, oven tower, larder'],
            ['Wall units', 'cupboards, built-in microwave, open shelves and niches'],
            ['Island', 'to stand free in the middle of the room'],
          ],
        },
        {
          alt: 'A white handleless kitchen with a concrete worktop, induction hob and oak shelves',
          h: 'Choose the worktop, colour and handles',
          p: 'Change the look of the whole kitchen at once, or one unit at a time.',
          list: [
            ['Worktops', 'quartz, granite, marble, travertine, slate, terrazzo, concrete, oak, walnut and brushed steel'],
            ['Fronts', 'any colour, applied to every unit in one step'],
            ['Handles', 'bar handles or a handleless look'],
          ],
        },
      ],
      steps: [
        ['Draw the room', 'Enter the wall lengths and add the doors and windows.'],
        ['Place the units', 'Add cabinets and appliances from the Kitchen category.'],
        ['Pick the finishes', 'Choose the worktop, front colour and handles.'],
        ['Look at it in 3D', 'Check the layout, then save a picture to take to the showroom.'],
      ],
      faq: [
        ['What can I do with the free 3D kitchen planner?', 'Edit the furnished examples, resize cabinets, move appliances and export a dimensioned SVG. The examples include upper cabinets with LED lighting, a concealed extractor, a dishwasher and a built-in fridge-freezer. Adding these units from the catalog and exporting PDFs require HomeDesigner Pro.'],
        ['Can I export a kitchen plan with dimensions and electrical outlets?', 'Open Kitchen drawings to see the top view and a front view of each fitted wall. Select a wall to add sockets or change their positions. The drawings include cabinet sizes and outlet centre measurements from the left edge and the floor.'],
        ['Can I stack a microwave above a built-in oven?', 'Yes. Open the U-shaped or galley example to try a tall unit with drawers below the oven and a microwave above it. The L-shaped example puts the microwave in a wall cabinet and the oven under the hob.'],
        ['Can I change the worktop material?', 'Yes. Pick from stone, wood, concrete and steel worktops, and apply the choice to the whole kitchen in one step.'],
        ['Can I set my own cabinet widths?', 'Yes. Every unit can be resized, so you can match the sizes your kitchen supplier offers.'],
      ],
    },
    de: {
      slug: 'kuechenplaner',
      nav: 'Küchenplaner',
      // R22 (Search Console, 13 Dec): the searched phrases first; read 27 Jan.
      title: '3D-Küchenplaner kostenlos – Küche planen in 3D | HomeDesigner',
      description:
        'Einbauküche in 3D planen: Schränke, Schubladen, Einbaubackofen, Kochfeld, Kühlschrank, Mikrowelle, Spüle und Dunstabzugshaube. Kostenlos für Android und im Web.',
      h1: ['Kostenloser 3D-Küchenplaner', 'Küche zuhause planen, mit Einbaugeräten'],
      sub: 'Reihe Schränke an der Wand auf, setze Backofen, Kochfeld, Spüle und Kühlschrank ein, wähle eine Arbeitsplatte und sieh deine Küche in 3D, bevor du auch nur einen Schrank bestellst.',
      heroAlt: 'Weiße Einbauküche in 3D mit Kücheninsel, Backofen-Hochschrank, Einbaumikrowelle, Spüle und Kochfeld',
      kicker: 'Küche planen',
      heading: 'Jeder Schrank der Einbauküche, maßstabsgetreu',
      lead: 'Der Küchenplaner ist Teil von HomeDesigner. Deine Küche steht deshalb im echten Raum, mit seinen Türen und Fenstern und dem Esstisch gleich daneben.',
      rows: [
        {
          alt: 'Dunkelblaue Küche mit schwarzer Granit-Arbeitsplatte, Gasherd, Dunstabzugshaube und Hängeschränken',
          h: 'Schränke, Schubladen und Einbaugeräte',
          p: 'Jeder Schrank lässt sich auf die benötigte Breite bringen und gegen einen anderen Typ tauschen, ohne seinen Platz in der Küchenzeile zu verlieren.',
          list: [
            ['Unterschränke', 'Türschränke, Schubladenschränke, Eckschränke, Spülenschrank, Geschirrspüler'],
            ['Kochen', 'Induktions- und Gaskochfeld, Einbaubackofen, Gasherd, Dunstabzugshaube'],
            ['Hochschränke', 'integrierter Kühlschrank, Backofen-Hochschrank, Vorratsschrank'],
            ['Hängeschränke', 'Schränke, Einbaumikrowelle, offene Regale und Nischen'],
            ['Kücheninsel', 'steht frei mitten im Raum'],
          ],
        },
        {
          alt: 'Weiße grifflose Küche mit Beton-Arbeitsplatte, Induktionskochfeld und Regalen aus Eiche',
          h: 'Arbeitsplatte, Farbe und Griffe wählen',
          p: 'Ändere das Aussehen der ganzen Küche auf einmal oder Schrank für Schrank.',
          list: [
            ['Arbeitsplatten', 'Quarz, Granit, Marmor, Travertin, Schiefer, Terrazzo, Beton, Eiche, Nussbaum und gebürsteter Edelstahl'],
            ['Fronten', 'jede Farbe, in einem Schritt auf alle Schränke angewendet'],
            ['Griffe', 'Stangengriffe oder grifflose Optik'],
          ],
        },
      ],
      steps: [
        ['Raum zeichnen', 'Gib die Wandlängen ein und setze Türen und Fenster.'],
        ['Schränke platzieren', 'Füge Schränke und Geräte aus der Kategorie Küche hinzu.'],
        ['Oberflächen wählen', 'Wähle Arbeitsplatte, Frontfarbe und Griffe.'],
        ['In 3D ansehen', 'Prüfe die Aufteilung und speichere ein Bild fürs Küchenstudio.'],
      ],
      faq: [
        ['Ist der Küchenplaner kostenlos?', 'Ja. Du kannst eine Küche kostenlos planen und in 3D ansehen, in der Android-App und in der Web-App. Im Browser ist 3D 3 Minuten lang kostenlos. Einige Katalogartikel und Bilder ohne Wasserzeichen gehören zu HomeDesigner Pro.'],
        ['Kann ich Einbaugeräte einplanen?', 'Ja. Es gibt Schränke für Einbaubackofen, Backofen-Hochschrank, Induktions- und Gaskochfeld, integrierten Kühlschrank, Einbaumikrowelle, Geschirrspüler, Spüle und Dunstabzugshaube.'],
        ['Kann ich das Material der Arbeitsplatte ändern?', 'Ja. Wähle zwischen Arbeitsplatten aus Stein, Holz, Beton und Edelstahl und übernimm die Auswahl in einem Schritt für die ganze Küche.'],
        ['Kann ich eigene Schrankbreiten festlegen?', 'Ja. Jeder Schrank lässt sich in der Größe anpassen, passend zu den Maßen, die dein Küchenhersteller anbietet.'],
      ],
      card: ['Küchenplaner', 'Schränke, Schubladen, Einbaubackofen, Kochfeld, Kühlschrank und Spüle, mit der Arbeitsplatte deiner Wahl.', 'Einbauküche mit Kücheninsel in 3D'],
    },
    fr: {
      slug: 'plan-cuisine-3d',
      nav: 'Cuisine 3D',
      title: 'Plan de cuisine 3D gratuit — créez votre cuisine | HomeDesigner',
      description:
        'Concevez une cuisine équipée en 3D : meubles bas et hauts, tiroirs, four encastré, plaque de cuisson, réfrigérateur, micro-ondes, évier et hotte. Gratuit.',
      h1: ['Planificateur de cuisine 3D gratuit', 'avec électroménager encastré'],
      sub: 'Alignez les meubles le long du mur, intégrez le four, la plaque, l’évier et le réfrigérateur, choisissez un plan de travail et voyez votre cuisine en 3D avant de commander le moindre meuble.',
      heroAlt: 'Cuisine équipée blanche en 3D avec îlot, colonne four, micro-ondes encastré, évier et plaque de cuisson',
      kicker: 'Conception de cuisine',
      heading: 'Chaque meuble d’une cuisine équipée, à l’échelle',
      lead: 'Le planificateur de cuisine fait partie de HomeDesigner : votre cuisine prend place dans la vraie pièce, avec ses portes, ses fenêtres et la table à manger juste à côté.',
      rows: [
        {
          alt: 'Cuisine bleu marine avec plan de travail en granit noir, cuisinière à gaz, hotte et meubles hauts',
          h: 'Meubles, tiroirs et appareils encastrés',
          p: 'Chaque meuble se redimensionne à la largeur voulue et se remplace par un autre type sans perdre sa place dans l’alignement.',
          list: [
            ['Meubles bas', 'placards, meubles à tiroirs, meubles d’angle, meuble sous-évier, lave-vaisselle'],
            ['Cuisson', 'plaques à induction et à gaz, four encastré, cuisinière à gaz, hotte aspirante'],
            ['Colonnes', 'réfrigérateur intégré, colonne four, garde-manger'],
            ['Meubles hauts', 'placards, micro-ondes encastré, étagères ouvertes et niches'],
            ['Îlot', 'à poser librement au milieu de la pièce'],
          ],
        },
        {
          alt: 'Cuisine blanche sans poignées avec plan de travail en béton, plaque à induction et étagères en chêne',
          h: 'Choisissez le plan de travail, la couleur et les poignées',
          p: 'Changez le style de toute la cuisine d’un coup, ou meuble par meuble.',
          list: [
            ['Plans de travail', 'quartz, granit, marbre, travertin, ardoise, terrazzo, béton, chêne, noyer et inox brossé'],
            ['Façades', 'toutes les couleurs, appliquées à tous les meubles en une seule fois'],
            ['Poignées', 'poignées barres ou style sans poignées'],
          ],
        },
      ],
      steps: [
        ['Dessinez la pièce', 'Saisissez la longueur des murs et ajoutez les portes et les fenêtres.'],
        ['Placez les meubles', 'Ajoutez meubles et appareils depuis la catégorie Cuisine.'],
        ['Choisissez les finitions', 'Sélectionnez le plan de travail, la couleur des façades et les poignées.'],
        ['Regardez le résultat en 3D', 'Vérifiez l’agencement, puis enregistrez une image à montrer au cuisiniste.'],
      ],
      faq: [
        ['Le planificateur de cuisine est-il gratuit ?', 'Oui. Vous pouvez concevoir une cuisine et la voir en 3D gratuitement dans l’appli Android et dans l’appli web. Sur le web, la 3D est gratuite pendant 3 minutes. Certains éléments du catalogue et les images sans filigrane font partie de HomeDesigner Pro.'],
        ['Puis-je prévoir des appareils encastrés ?', 'Oui. Il existe des meubles pour un four encastré, une colonne four, des plaques à induction et à gaz, un réfrigérateur intégré, un micro-ondes encastré, un lave-vaisselle, un évier et une hotte aspirante.'],
        ['Puis-je changer le matériau du plan de travail ?', 'Oui. Choisissez parmi des plans de travail en pierre, en bois, en béton et en inox, et appliquez votre choix à toute la cuisine en une seule fois.'],
        ['Puis-je définir mes propres largeurs de meubles ?', 'Oui. Chaque meuble se redimensionne, ce qui permet de reprendre les dimensions proposées par votre cuisiniste.'],
      ],
      card: ['Planificateur de cuisine', 'Meubles, tiroirs, four encastré, plaque, réfrigérateur et évier, avec le plan de travail de votre choix.', 'Cuisine équipée avec îlot en 3D'],
    },
    es: {
      slug: 'planificador-de-cocinas',
      nav: 'Cocinas',
      title: 'Planificador de cocinas 3D gratis y online | HomeDesigner',
      description:
        'Diseña una cocina en 3D: muebles bajos y altos, cajoneras, horno integrado, placa, frigorífico, microondas, fregadero y campana. Gratis en Android y en la web.',
      h1: ['Planificador de cocinas 3D gratis', 'con electrodomésticos integrados'],
      sub: 'Alinea los muebles a lo largo de la pared, coloca el horno, la placa, el fregadero y el frigorífico, elige una encimera y mira tu cocina en 3D antes de encargar un solo módulo.',
      heroAlt: 'Cocina blanca en 3D con isla, columna de horno, microondas integrado, fregadero y placa',
      kicker: 'Diseño de cocinas',
      heading: 'Cada módulo de la cocina, a escala',
      lead: 'El planificador de cocinas forma parte de HomeDesigner, así que tu cocina queda dentro de la habitación real, con sus puertas, sus ventanas y la mesa del comedor al lado.',
      rows: [
        {
          alt: 'Cocina azul marino con encimera de granito negro, cocina de gas, campana y muebles altos',
          h: 'Muebles, cajones y electrodomésticos integrados',
          p: 'Cada módulo se puede ajustar al ancho que necesites y cambiar por otro tipo sin perder su sitio en la fila.',
          list: [
            ['Muebles bajos', 'armarios, cajoneras, rinconeras, mueble de fregadero, lavavajillas'],
            ['Cocción', 'placas de inducción y de gas, horno integrado, cocina de gas, campana extractora'],
            ['Columnas', 'frigorífico integrado, columna de horno, despensa'],
            ['Muebles altos', 'armarios, microondas integrado, estantes abiertos y nichos'],
            ['Isla', 'para colocarla exenta en el centro de la habitación'],
          ],
        },
        {
          alt: 'Cocina blanca sin tiradores con encimera de hormigón, placa de inducción y estantes de roble',
          h: 'Elige la encimera, el color y los tiradores',
          p: 'Cambia el aspecto de toda la cocina de una vez, o módulo a módulo.',
          list: [
            ['Encimeras', 'cuarzo, granito, mármol, travertino, pizarra, terrazo, hormigón, roble, nogal y acero cepillado'],
            ['Frentes', 'cualquier color, aplicado a todos los módulos en un solo paso'],
            ['Tiradores', 'tiradores de barra o un diseño sin tiradores'],
          ],
        },
      ],
      steps: [
        ['Dibuja la habitación', 'Introduce la longitud de las paredes y añade las puertas y ventanas.'],
        ['Coloca los módulos', 'Añade muebles y electrodomésticos de la categoría Cocina.'],
        ['Elige los acabados', 'Escoge la encimera, el color de los frentes y los tiradores.'],
        ['Mírala en 3D', 'Revisa la distribución y guarda una imagen para llevarla a la tienda.'],
      ],
      faq: [
        ['¿El planificador de cocinas es gratis?', 'Sí. Puedes diseñar una cocina y verla en 3D gratis en la app de Android y en la app web. En la web, el 3D gratis dura 3 minutos. Algunos elementos del catálogo y las imágenes sin marca de agua forman parte de HomeDesigner Pro.'],
        ['¿Puedo incluir electrodomésticos integrados?', 'Sí. Hay módulos para horno integrado, columna de horno, placas de inducción y de gas, frigorífico integrado, microondas integrado, lavavajillas, fregadero y campana extractora.'],
        ['¿Puedo cambiar el material de la encimera?', 'Sí. Elige entre encimeras de piedra, madera, hormigón y acero, y aplica la elección a toda la cocina en un solo paso.'],
        ['¿Puedo definir el ancho de los muebles?', 'Sí. Todos los módulos se pueden redimensionar, así puedes ajustarlos a las medidas que ofrece tu proveedor de cocinas.'],
      ],
      card: ['Planificador de cocinas', 'Muebles, cajones, horno integrado, placa, frigorífico y fregadero, con la encimera que elijas.', 'Cocina con isla en 3D'],
    },
  },
  {
    hero: { src: 'room-planner-3d.webp', w: 1020, h: 765 },
    shots: [
      { src: 'phone-4-catalog.webp', w: 720, h: 1560, phone: true },
      { src: 'open-plan.webp', w: 640, h: 640 },
    ],
    cardImg: { src: 'room-planner-3d.webp', w: 1020, h: 765 },
    en: {
      slug: 'room-planner',
      nav: 'Room planner',
      title: 'Free Room Planner — Room Design in 2D & 3D | HomeDesigner',
      description:
        'Room design app to plan a living room, bedroom, bathroom or office to scale. Draw the room, add furniture, pick floors and wall colours, see it in 3D. Free.',
      h1: ['Free room planner', 'to furnish any room to scale'],
      sub: 'Draw the room with its real measurements, move the furniture around until the layout works, and look at the result in 3D. For a living room, bedroom, bathroom or office.',
      heroAlt: 'A home in 3D seen from above with the roof off, showing a furnished living room, dining area and kitchen',
      kicker: 'Room design app',
      heading: 'Try the layout before you move a single piece',
      lead: 'HomeDesigner is a room planner as well as a floor plan maker. Plan one room or the whole home, try a furniture layout before you buy, and open the same project on your phone and in the browser.',
      rows: [
        {
          alt: 'The furniture catalog on a phone, open below a floor plan, with categories for living room, bedroom, dining and kitchen',
          h: 'Furniture for every room, placed to scale',
          p: 'Pick pieces from a large catalog and drop them into the room. Each one keeps its real size, so you can see at once whether the sofa fits along the wall and whether the bed leaves room for the wardrobe.',
          list: [
            ['Living room, bedroom, bathroom and office', 'plus kitchen, lighting and garden furniture'],
            ['Resize and rotate', 'set each piece to the size you need and turn it into place'],
            ['Floors and walls', 'wood, tile, marble, granite, concrete and wall colours'],
          ],
        },
        {
          alt: 'A furnished open-plan home seen from above: living area, dining table, kitchen, bedroom and bathroom',
          h: 'Draw the room, then see it in 3D',
          p: 'Enter the wall lengths, add the doors and windows, and the room is ready to furnish. One tap switches from the 2D plan to 3D, where you can look down into the room like a dollhouse or walk through it.',
          list: [
            ['Exact measurements', 'type a length or drag a corner, in metric or imperial'],
            ['Import a plan', 'trace over a PDF, a photo or a DXF file of your home'],
            ['Sunlight and photo mode', 'set the time of day and save a still image of the view'],
          ],
        },
      ],
      steps: [
        ['Draw the room', 'Enter the wall lengths and add the doors and windows.'],
        ['Add furniture', 'Drag pieces in from the catalog and arrange them to scale.'],
        ['Choose floors and walls', 'Pick the floor material and the wall colours.'],
        ['Look at it in 3D', 'Walk through the room and save a picture of the view.'],
      ],
      faq: [
        ['Is the room planner free?', 'Yes. You can draw a room, furnish it and view it in 3D for free, on Android and in the web app. On the web, free 3D lasts 3 minutes. HomeDesigner Pro adds the complete catalog, several storeys, PDF export, watermark-free images, and lets you keep as many projects as you like.'],
        ['Which rooms can I plan?', 'Any room. The catalog has furniture for the living room, bedroom, bathroom, kitchen and office, as well as lighting and garden furniture.'],
        ['Is the furniture to scale?', 'Yes. The room is drawn with real measurements, and every piece of furniture has a real size that you can change, so the layout on screen matches the room.'],
        ['Do I need an account?', 'No. You can start without an account, and designs are saved on your device. Sign in with Google if you want to sync projects across devices.'],
      ],
    },
    de: {
      slug: 'raumplaner',
      nav: 'Raumplaner',
      title: 'Raumplaner kostenlos — Zimmerplaner in 3D | HomeDesigner',
      description:
        'Wohnzimmer, Schlafzimmer, Bad oder Büro maßstabsgetreu planen: Raum zeichnen, Möbel stellen, Böden und Wandfarben wählen und alles in 3D ansehen. Kostenlos.',
      h1: ['Kostenloser 3D-Raumplaner', 'und Zimmerplaner'],
      more: ['Kostenloser Raumplaner', 'Zeichne das Zimmer mit seinen echten Maßen, schiebe die Möbel, bis die Aufteilung passt, und sieh dir das Ergebnis in 3D an.'],
      sub: 'Zeichne das Zimmer mit seinen echten Maßen, schiebe die Möbel, bis die Aufteilung passt, und sieh dir das Ergebnis in 3D an. Für Wohnzimmer, Schlafzimmer, Bad oder Büro.',
      heroAlt: 'Ein Haus in 3D von oben ohne Dach, mit eingerichtetem Wohnzimmer, Essbereich und Küche',
      kicker: 'Für jedes Zimmer',
      heading: 'Teste die Aufteilung, bevor du ein Möbelstück rückst',
      lead: 'HomeDesigner ist Raumplaner und Grundriss-Planer zugleich. Plane ein einzelnes Zimmer oder das ganze Zuhause, teste die Möbelaufstellung vor dem Kauf und öffne dasselbe Projekt auf dem Handy und im Browser.',
      rows: [
        {
          alt: 'Möbelkatalog auf dem Handy, geöffnet unter einem Grundriss, mit Kategorien für Wohnen, Schlafen, Essen und Küche',
          h: 'Möbel für jedes Zimmer, maßstabsgetreu platziert',
          p: 'Wähle Möbel aus einem großen Katalog und stelle sie ins Zimmer. Jedes Stück behält seine echte Größe. So siehst du sofort, ob das Sofa an die Wand passt und ob neben dem Bett noch Platz für den Schrank bleibt.',
          list: [
            ['Wohnzimmer, Schlafzimmer, Bad und Büro', 'dazu Küche, Leuchten und Gartenmöbel'],
            ['Skalieren und drehen', 'jedes Möbelstück auf die passende Größe bringen und ausrichten'],
            ['Böden und Wände', 'Holz, Fliesen, Marmor, Granit, Beton und Wandfarben'],
          ],
        },
        {
          alt: 'Eingerichtetes offenes Zuhause von oben: Wohnbereich, Esstisch, Küche, Schlafzimmer und Bad',
          h: 'Raum zeichnen und in 3D ansehen',
          p: 'Gib die Wandlängen ein, setze Türen und Fenster, und schon lässt sich das Zimmer einrichten. Ein Tipp wechselt vom 2D-Plan zu 3D. Dort schaust du von oben hinein wie in ein Puppenhaus oder gehst durch den Raum.',
          list: [
            ['Exakte Maße', 'Länge eintippen oder Ecke ziehen, metrisch oder imperial'],
            ['Plan importieren', 'PDF, Foto oder DXF-Datei deines Zuhauses nachzeichnen'],
            ['Sonnenlicht und Fotomodus', 'Tageszeit einstellen und ein Standbild der Ansicht speichern'],
          ],
        },
      ],
      steps: [
        ['Raum zeichnen', 'Gib die Wandlängen ein und setze Türen und Fenster.'],
        ['Möbel hinzufügen', 'Zieh Möbel aus dem Katalog in den Plan und stelle sie maßstabsgetreu auf.'],
        ['Böden und Wände wählen', 'Lege den Bodenbelag und die Wandfarben fest.'],
        ['In 3D ansehen', 'Geh durch das Zimmer und speichere ein Bild der Ansicht.'],
      ],
      faq: [
        ['Ist der Raumplaner kostenlos?', 'Ja. Zimmer zeichnen, einrichten und in 3D ansehen ist kostenlos, in der Android-App und in der Web-App. Im Browser ist 3D 3 Minuten lang kostenlos. HomeDesigner Pro bietet zusätzlich den kompletten Katalog, mehrere Etagen, PDF-Export, Bilder ohne Wasserzeichen und unbegrenzt viele gespeicherte Projekte.'],
        ['Welche Räume kann ich planen?', 'Jeden Raum. Der Katalog enthält Möbel für Wohnzimmer, Schlafzimmer, Bad, Küche und Büro sowie Leuchten und Gartenmöbel.'],
        ['Sind die Möbel maßstabsgetreu?', 'Ja. Der Raum wird mit echten Maßen gezeichnet, und jedes Möbelstück hat eine echte Größe, die du anpassen kannst. Die Aufteilung auf dem Bildschirm entspricht also dem Zimmer.'],
        ['Brauche ich ein Konto?', 'Nein. Du kannst ohne Konto starten, und deine Entwürfe werden auf dem Gerät gespeichert. Melde dich mit Google an, wenn du Projekte geräteübergreifend synchronisieren möchtest.'],
      ],
      card: ['Raumplaner', 'Richte Wohnzimmer, Schlafzimmer, Bad oder Büro maßstabsgetreu ein und sieh es dir in 3D an.', 'Eingerichtetes offenes Zuhause von oben'],
    },
    fr: {
      slug: 'amenagement-interieur',
      nav: 'Aménagement',
      title: 'Aménagement intérieur 3D gratuit — plan de pièce | HomeDesigner',
      description:
        'Aménagez un salon, une chambre, une salle de bain ou un bureau à l’échelle : dessinez la pièce, placez les meubles, choisissez les sols et voyez le tout en 3D.',
      h1: ['Planificateur de pièces gratuit', 'pour aménager chaque pièce à l’échelle'],
      sub: 'Dessinez la pièce avec ses vraies dimensions, déplacez les meubles jusqu’à trouver le bon agencement, puis regardez le résultat en 3D. Pour un salon, une chambre, une salle de bain ou un bureau.',
      heroAlt: 'Maison en 3D vue d’en haut, sans toit, avec un salon meublé, un coin repas et une cuisine',
      kicker: 'Aménagement intérieur',
      heading: 'Testez l’agencement avant de déplacer le moindre meuble',
      lead: 'HomeDesigner est à la fois un planificateur de pièces et un créateur de plans de maison. Aménagez une seule pièce ou tout le logement, testez un agencement avant d’acheter et ouvrez le même projet sur votre téléphone et dans le navigateur.',
      rows: [
        {
          alt: 'Catalogue de meubles sur un téléphone, ouvert sous un plan, avec les catégories salon, chambre, salle à manger et cuisine',
          h: 'Des meubles pour chaque pièce, placés à l’échelle',
          p: 'Choisissez des meubles dans un grand catalogue et posez-les dans la pièce. Chacun garde sa taille réelle : vous voyez tout de suite si le canapé tient le long du mur et si le lit laisse de la place à l’armoire.',
          list: [
            ['Salon, chambre, salle de bain et bureau', 'ainsi que cuisine, luminaires et mobilier de jardin'],
            ['Redimensionner et pivoter', 'donnez à chaque meuble la taille voulue et orientez-le'],
            ['Sols et murs', 'bois, carrelage, marbre, granit, béton et couleurs de murs'],
          ],
        },
        {
          alt: 'Logement ouvert et meublé vu d’en haut : coin salon, table à manger, cuisine, chambre et salle de bain',
          h: 'Dessinez la pièce, puis voyez-la en 3D',
          p: 'Saisissez la longueur des murs, ajoutez les portes et les fenêtres, et la pièce est prête à meubler. Un geste suffit pour passer du plan 2D à la 3D, où vous regardez la pièce d’en haut comme une maquette ou la parcourez de l’intérieur.',
          list: [
            ['Mesures exactes', 'saisissez une longueur ou faites glisser un angle, en métrique ou en impérial'],
            ['Import d’un plan', 'décalquez un PDF, une photo ou un fichier DXF de votre logement'],
            ['Lumière du soleil et mode photo', 'réglez l’heure de la journée et enregistrez une image fixe de la vue'],
          ],
        },
      ],
      steps: [
        ['Dessinez la pièce', 'Saisissez la longueur des murs et ajoutez les portes et les fenêtres.'],
        ['Ajoutez des meubles', 'Faites-les glisser depuis le catalogue et disposez-les à l’échelle.'],
        ['Choisissez sols et murs', 'Sélectionnez le revêtement de sol et les couleurs des murs.'],
        ['Regardez le résultat en 3D', 'Parcourez la pièce et enregistrez une image de la vue.'],
      ],
      faq: [
        ['Le planificateur de pièces est-il gratuit ?', 'Oui. Vous pouvez dessiner une pièce, la meubler et la voir en 3D gratuitement, sur Android et dans l’appli web. Sur le web, la 3D est gratuite pendant 3 minutes. HomeDesigner Pro ajoute le catalogue complet, plusieurs étages, l’export PDF, des images sans filigrane et un nombre illimité de projets enregistrés.'],
        ['Quelles pièces puis-je aménager ?', 'Toutes. Le catalogue propose des meubles pour le salon, la chambre, la salle de bain, la cuisine et le bureau, ainsi que des luminaires et du mobilier de jardin.'],
        ['Les meubles sont-ils à l’échelle ?', 'Oui. La pièce est dessinée avec ses mesures réelles et chaque meuble a une taille réelle que vous pouvez modifier : l’agencement à l’écran correspond donc à la pièce.'],
        ['Faut-il créer un compte ?', 'Non. Vous pouvez commencer sans compte, et vos projets sont enregistrés sur l’appareil. Connectez-vous avec Google si vous voulez synchroniser vos projets entre vos appareils.'],
      ],
      card: ['Aménagement intérieur', 'Meublez un salon, une chambre, une salle de bain ou un bureau à l’échelle et voyez le résultat en 3D.', 'Logement ouvert et meublé vu d’en haut'],
    },
    es: {
      slug: 'planificador-de-habitaciones',
      nav: 'Habitaciones',
      title: 'Planificador de habitaciones 3D gratis y online | HomeDesigner',
      description:
        'Planifica un salón, un dormitorio, un baño o una oficina a escala: dibuja la habitación, coloca los muebles, elige suelos y colores de pared y mírala en 3D.',
      h1: ['Planificador de habitaciones gratis', 'para amueblar cualquier estancia a escala'],
      sub: 'Dibuja la habitación con sus medidas reales, mueve los muebles hasta que la distribución funcione y mira el resultado en 3D. Para un salón, un dormitorio, un baño o una oficina.',
      heroAlt: 'Una casa en 3D vista desde arriba y sin tejado, con el salón amueblado, el comedor y la cocina',
      kicker: 'Diseño de habitaciones',
      heading: 'Prueba la distribución antes de mover un solo mueble',
      lead: 'HomeDesigner es un planificador de habitaciones además de un creador de planos. Planifica una sola habitación o toda la casa, prueba la distribución de los muebles antes de comprar y abre el mismo proyecto en tu teléfono y en el navegador.',
      rows: [
        {
          alt: 'Catálogo de muebles en un teléfono, abierto bajo un plano, con categorías de salón, dormitorio, comedor y cocina',
          h: 'Muebles para cada habitación, colocados a escala',
          p: 'Elige piezas de un gran catálogo y colócalas en la habitación. Cada una mantiene su tamaño real, así ves enseguida si el sofá cabe en la pared y si la cama deja sitio para el armario.',
          list: [
            ['Salón, dormitorio, baño y oficina', 'además de cocina, iluminación y muebles de jardín'],
            ['Cambia el tamaño y gira', 'ajusta cada mueble a la medida que necesitas y oriéntalo'],
            ['Suelos y paredes', 'madera, azulejo, mármol, granito, hormigón y colores de pared'],
          ],
        },
        {
          alt: 'Vivienda diáfana amueblada vista desde arriba: zona de estar, mesa de comedor, cocina, dormitorio y baño',
          h: 'Dibuja la habitación y mírala en 3D',
          p: 'Introduce la longitud de las paredes, añade las puertas y ventanas y la habitación queda lista para amueblar. Con un toque pasas del plano 2D al 3D, donde puedes mirarla desde arriba como una maqueta o pasearte por ella.',
          list: [
            ['Medidas exactas', 'escribe una longitud o arrastra una esquina, en sistema métrico o imperial'],
            ['Importa un plano', 'calca un PDF, una foto o un archivo DXF de tu casa'],
            ['Luz del sol y modo foto', 'ajusta la hora del día y guarda una imagen fija de la vista'],
          ],
        },
      ],
      steps: [
        ['Dibuja la habitación', 'Introduce la longitud de las paredes y añade las puertas y ventanas.'],
        ['Añade muebles', 'Arrástralos desde el catálogo y colócalos a escala.'],
        ['Elige suelos y paredes', 'Escoge el material del suelo y los colores de pared.'],
        ['Mírala en 3D', 'Recorre la habitación y guarda una imagen de la vista.'],
      ],
      faq: [
        ['¿El planificador de habitaciones es gratis?', 'Sí. Puedes dibujar una habitación, amueblarla y verla en 3D gratis, en Android y en la app web. En la web, el 3D gratis dura 3 minutos. HomeDesigner Pro añade el catálogo completo, varias plantas, la exportación en PDF, imágenes sin marca de agua y proyectos guardados ilimitados.'],
        ['¿Qué habitaciones puedo planificar?', 'Cualquiera. El catálogo tiene muebles para el salón, el dormitorio, el baño, la cocina y la oficina, además de iluminación y muebles de jardín.'],
        ['¿Los muebles están a escala?', 'Sí. La habitación se dibuja con medidas reales y cada mueble tiene un tamaño real que puedes cambiar, así que la distribución en pantalla se corresponde con la habitación.'],
        ['¿Necesito una cuenta?', 'No. Puedes empezar sin cuenta, y los diseños se guardan en tu dispositivo. Inicia sesión con Google si quieres sincronizar tus proyectos entre dispositivos.'],
      ],
      card: ['Planificador de habitaciones', 'Amuebla un salón, un dormitorio, un baño o una oficina a escala y míralo en 3D.', 'Vivienda diáfana amueblada vista desde arriba'],
    },
  },
  {
    hero: { src: 'ai-after.webp', w: 1264, h: 848 },
    shots: [
      { src: 'ai-before.webp', w: 1230, h: 768 },
      { src: 'plan-2d.webp', w: 1280, h: 823 },
    ],
    cardImg: { src: 'ai-after.webp', w: 1264, h: 848 },
    // A plan image and the 3D view the app's own import made from it (see drafts/hd-site-traffic-2026-11-27.md, T3).
    compare: {
      before: { src: 'plan-to-3d-before.webp', w: 1056, h: 880 },
      after: { src: 'plan-to-3d-after.webp', w: 1056, h: 880 },
    },
    en: {
      slug: 'ai-home-design',
      nav: 'AI design',
      title: 'AI House Plan Generator — Free First Plan | HomeDesigner',
      description:
        'Describe your home and get a house plan you can edit, then turn the 3D view into a photo-like AI render. Your first AI plan is on free points.',
      h1: ['AI house plan generator', 'editable plans and renders'],
      more: ['AI home design', 'Describe the home you want in plain words and get a floor plan you can edit.'],
      sub: 'Describe the home you want in plain words and get a house plan you can edit. Sign in with Google for a free account: your free points cover one AI plan or three AI changes.',
      heroAlt: 'An AI render of a furnished house cut open to show the living room, kitchen and bathroom',
      kicker: 'AI tools in the app',
      heading: 'AI that makes real projects',
      lead: 'The AI tools use the plan you are working on, so the result is a real HomeDesigner project with walls and furniture you can move, not just a picture.',
      rows: [
        {
          alt: 'The 3D view of a house before the AI render',
          h: 'AI render: from 3D view to photo',
          p: 'Frame a view in 3D and send it for rendering. In about fifteen seconds you get a photo-like image that keeps your layout, with realistic materials, light and planting. The picture above is the render of the view on this side.',
          list: [
            ['Any signed-in account', 'can render, with or without the watermark'],
            ['Pro', 'renders are always watermark-free'],
            ['Privacy', 'only the preview image is sent, never your plan file or account details'],
          ],
        },
        {
          alt: 'An editable floor plan with rooms and furniture',
          h: 'AI floor plan generator',
          p: 'House map design with AI, without drawing it yourself: answer a few questions (storeys, bedrooms, bathrooms, size, garage) and add anything else in your own words. You get a furnished floor plan to edit like any other project, and you can ask for changes.',
          list: [
            ['Editable result', 'real walls, doors, windows and furniture'],
            ['Revise it', 'describe what to change and generate again'],
            ['Designer review', 'ask for written advice on your current layout'],
            ['Voice tour', 'a narrated walk through your home (Pro)'],
          ],
        },
      ],
      steps: [
        ['Sign in', 'AI tools need a free account with a verified Google sign-in.'],
        ['Describe your home', 'Fill in the short form and add your wishes in plain words.'],
        ['Edit the plan', 'Move walls and furniture, or ask the AI to revise it.'],
        ['Render it', 'Switch to 3D and turn the view into a photo-like picture.'],
      ],
      compare: {
        kicker: 'Before and after',
        heading: 'From a floor plan to 3D',
        lead: 'Already have a plan? Import it instead of describing it. This is a black-and-white drawing of one of our sample homes, and the 3D view HomeDesigner made from it: the walls were detected automatically and the rooms got their floors. Nothing was redrawn by hand.',
        beforeAlt: 'A black-and-white ground floor plan with a great room, a bedroom and a bathroom',
        afterAlt: 'The same floor plan in the HomeDesigner 3D view, with walls and room floors, seen from above',
        beforeCap: ['Before', 'the floor plan image that was imported'],
        afterCap: ['After', 'the walls and rooms in 3D, ready for doors, windows and furniture'],
        note: 'Wall detection is image analysis, not generative AI. Importing needs no points. You add doors, windows and furniture afterwards.',
      },
      faq: [
        ['Is there an AI floor plan generator in HomeDesigner?', 'Yes. Open AI plan, choose the storeys, bedrooms, bathrooms and total size, say whether you want a garage and furniture, and describe the home in your own words. You get a floor plan with walls, doors and windows that opens as a normal project. Drawing it can take up to a minute.'],
        ['Is the AI house plan generator free?', 'The app is free to download, and drawing, furnishing and importing a plan need no points. An AI house plan costs AI points. A new account with a verified Google sign-in gets free points that cover one AI plan or three AI edits; after that, HomeDesigner Pro includes more. Plans with two or three storeys need HomeDesigner Pro.'],
        ['Can AI turn my own house map, PDF or photo into a design?', 'That is a different tool. The AI planner starts from your description, not from a file. To use a plan you already have, import a PDF, a photo or a scan: HomeDesigner detects the walls automatically, you set the scale with the real width of the plan, and it becomes 3D rooms. Clean black-and-white drawings work best, and you add doors, windows and furniture yourself.'],
        ['Can I build from an AI-generated house plan?', 'Treat it as a first draft. The AI lays out rectangular rooms from your answers; you can ask it for changes or edit every wall yourself. It is not a construction drawing, so have an architect or engineer check anything you plan to build.'],
        ['What do the AI tools cost?', 'They use points. A free account starts with free points that cover one AI plan or three AI edits, and HomeDesigner Pro includes more. Everything else in HomeDesigner works without points.'],
        ['Can I edit a plan the AI made?', 'Yes. The result is a normal HomeDesigner project. You can move walls, change rooms, swap furniture and view it in 3D.'],
        ['How close is the AI render to my design?', 'It keeps the layout, walls and main furniture of your 3D view and adds realistic materials and lighting. It can add small decorative details, so treat it as an impression, not a technical drawing.'],
        ['Where do my images go?', 'A render sends only the preview image to the rendering service. An AI plan sends your answers, and a designer review sends a picture of the plan. The privacy policy lists the services used.'],
      ],
    },
    de: {
      slug: 'ki-grundriss',
      nav: 'KI-Grundriss',
      title: 'KI-Grundriss & KI-Rendering — Haus planen mit KI | HomeDesigner',
      description:
        'Beschreibe dein Zuhause und erhalte einen bearbeitbaren Grundriss, verwandle die 3D-Ansicht in ein fotoähnliches KI-Rendering und nutze die KI-Designberatung.',
      h1: ['Haus planen mit KI', 'Grundrisse und Renderings'],
      sub: 'Beschreibe dein Wunschhaus in eigenen Worten und erhalte einen Grundriss, den du bearbeiten kannst. Verwandle danach die 3D-Ansicht in ein Bild, das wie ein Foto aussieht.',
      heroAlt: 'KI-Rendering eines eingerichteten Hauses im Aufschnitt mit Wohnzimmer, Küche und Bad',
      kicker: 'KI-Werkzeuge in der App',
      heading: 'KI, die echte Projekte erstellt',
      lead: 'Die KI-Werkzeuge nutzen den Plan, an dem du gerade arbeitest. Das Ergebnis ist deshalb ein echtes HomeDesigner-Projekt mit Wänden und Möbeln, die du verschieben kannst, und nicht bloß ein Bild.',
      rows: [
        {
          alt: 'Die 3D-Ansicht eines Hauses vor dem KI-Rendering',
          h: 'KI-Rendering: von der 3D-Ansicht zum Foto',
          p: 'Wähle in 3D einen Bildausschnitt und schicke ihn zum Rendern. Nach etwa fünfzehn Sekunden erhältst du ein fotoähnliches Bild, das deine Aufteilung beibehält, mit realistischen Materialien, Licht und Bepflanzung. Das Bild oben ist das Rendering der Ansicht hier daneben.',
          list: [
            ['Jedes angemeldete Konto', 'kann rendern, mit oder ohne Wasserzeichen'],
            ['Pro', 'Renderings sind immer ohne Wasserzeichen'],
            ['Datenschutz', 'gesendet wird nur das Vorschaubild, nie deine Plandatei oder deine Kontodaten'],
          ],
        },
        {
          alt: 'Bearbeitbarer Grundriss mit Räumen und Möbeln',
          h: 'KI-Grundriss-Generator',
          p: 'Beantworte ein paar Fragen (Etagen, Schlafzimmer, Bäder, Größe, Garage) und ergänze alles Weitere in eigenen Worten. Du erhältst einen eingerichteten Grundriss, den du wie jedes andere Projekt bearbeitest, und kannst Änderungen anfordern.',
          list: [
            ['Bearbeitbares Ergebnis', 'echte Wände, Türen, Fenster und Möbel'],
            ['Überarbeiten', 'beschreibe, was sich ändern soll, und lass den Plan neu erzeugen'],
            ['Designberatung', 'hol dir eine schriftliche Einschätzung zu deinem aktuellen Grundriss'],
            ['Vertonter Rundgang', 'eine gesprochene Führung durch dein Zuhause (Pro)'],
          ],
        },
      ],
      steps: [
        ['Anmelden', 'Die KI-Werkzeuge brauchen ein kostenloses Konto mit bestätigter Google-Anmeldung.'],
        ['Zuhause beschreiben', 'Fülle das kurze Formular aus und ergänze deine Wünsche in eigenen Worten.'],
        ['Plan bearbeiten', 'Verschiebe Wände und Möbel oder lass die KI den Plan überarbeiten.'],
        ['Rendern', 'Wechsle zu 3D und verwandle die Ansicht in ein fotoähnliches Bild.'],
      ],
      compare: {
        kicker: 'Vorher und nachher',
        heading: 'Vom Grundriss zur 3D-Ansicht',
        lead: 'Du hast schon einen Plan? Dann importiere ihn, statt ihn zu beschreiben. Das ist eine Schwarz-Weiß-Zeichnung eines unserer Beispielhäuser und die 3D-Ansicht, die HomeDesigner daraus erstellt hat: Die Wände wurden automatisch erkannt, die Räume haben ihre Böden bekommen. Nichts wurde von Hand nachgezeichnet.',
        beforeAlt: 'Schwarz-weißer Erdgeschoss-Grundriss mit Wohnraum, Schlafzimmer und Bad',
        afterAlt: 'Derselbe Grundriss in der 3D-Ansicht von HomeDesigner mit Wänden und Raumböden, von oben gesehen',
        beforeCap: ['Vorher', 'das importierte Grundriss-Bild'],
        afterCap: ['Nachher', 'Wände und Räume in 3D, bereit für Türen, Fenster und Möbel'],
        note: 'Die Wand-Erkennung ist Bildanalyse, keine generative KI. Der Import braucht keine Punkte. Türen, Fenster und Möbel fügst du danach selbst hinzu.',
      },
      faq: [
        ['Gibt es in HomeDesigner einen KI-Grundriss-Generator?', 'Ja. Im KI-Planer wählst du Etagen, Schlafzimmer, Bäder und Gesamtgröße, legst fest, ob du Garage und Möbel möchtest, und beschreibst das Haus in eigenen Worten. Du erhältst einen Grundriss mit Wänden, Türen und Fenstern, der sich als normales Projekt öffnet. Das Erstellen kann bis zu einer Minute dauern.'],
        ['Ist der KI-Hausplaner kostenlos?', 'Der Download der App ist kostenlos, und Zeichnen, Einrichten und Importieren brauchen keine Punkte. Ein KI-Grundriss kostet KI-Punkte. Ein neues Konto mit bestätigter Google-Anmeldung erhält Gratis-Punkte zum Ausprobieren; danach sind weitere Punkte in Pro enthalten. Pläne mit zwei oder drei Etagen brauchen HomeDesigner Pro.'],
        ['Kann die KI meinen eigenen Grundriss als PDF oder Foto umsetzen?', 'Das ist ein anderes Werkzeug. Der KI-Planer geht von deiner Beschreibung aus, nicht von einer Datei. Einen vorhandenen Plan importierst du als PDF, Foto oder Scan: HomeDesigner erkennt die Wände automatisch, du legst den Maßstab über die echte Breite des Plans fest, und daraus werden Räume in 3D. Klare Schwarz-Weiß-Zeichnungen funktionieren am besten; Türen, Fenster und Möbel ergänzt du selbst.'],
        ['Kann ich nach einem KI-Grundriss bauen?', 'Sieh ihn als ersten Entwurf. Die KI ordnet rechteckige Räume nach deinen Angaben an; du kannst Änderungen anfordern oder jede Wand selbst bearbeiten. Er ist keine Bauzeichnung: Lass alles, was du bauen willst, von einem Architekten oder Statiker prüfen.'],
        ['Was kosten die KI-Werkzeuge?', 'Sie verbrauchen Punkte: Ein kostenloses Konto startet mit Gratis-Punkten, und HomeDesigner Pro enthält weitere. Alles andere in HomeDesigner funktioniert ohne Punkte.'],
        ['Kann ich einen KI-Grundriss bearbeiten?', 'Ja. Das Ergebnis ist ein normales HomeDesigner-Projekt. Du kannst Wände verschieben, Räume ändern, Möbel tauschen und alles in 3D ansehen.'],
        ['Wie nah ist das KI-Rendering an meinem Entwurf?', 'Es behält Aufteilung, Wände und die wichtigsten Möbel deiner 3D-Ansicht bei und ergänzt realistische Materialien und Licht. Es kann kleine dekorative Details hinzufügen. Sieh es deshalb als Eindruck, nicht als technische Zeichnung.'],
        ['Wohin gehen meine Bilder?', 'Beim Rendering wird nur das Vorschaubild an den Rendering-Dienst gesendet. Ein KI-Grundriss sendet deine Antworten, eine Designberatung ein Bild des Plans. Die Datenschutzerklärung nennt die verwendeten Dienste.'],
      ],
      card: ['KI-Grundriss und KI-Rendering', 'Beschreibe dein Zuhause und erhalte einen Grundriss. Verwandle dann die 3D-Ansicht in ein fotoähnliches Bild.', 'Fotoähnliches KI-Rendering eines Hauses'],
    },
    fr: {
      slug: 'plan-maison-ia',
      nav: 'Plans IA',
      title: 'Plan de maison IA — générateur de plans et rendus | HomeDesigner',
      description:
        'Décrivez votre maison et obtenez un plan modifiable, transformez la vue 3D en rendu IA photoréaliste et demandez l’avis d’un designer IA sur votre agencement.',
      h1: ['Plan de maison par IA', 'plans et rendus photoréalistes'],
      sub: 'Décrivez la maison que vous voulez avec vos propres mots et obtenez un plan que vous pouvez modifier. Transformez ensuite la vue 3D en une image qui ressemble à une photo.',
      heroAlt: 'Rendu IA d’une maison meublée vue en coupe, avec le salon, la cuisine et la salle de bain',
      kicker: 'Outils IA dans l’appli',
      heading: 'Une IA qui crée de vrais projets',
      lead: 'Les outils IA partent du plan sur lequel vous travaillez. Le résultat est donc un vrai projet HomeDesigner, avec des murs et des meubles que vous pouvez déplacer, et pas seulement une image.',
      rows: [
        {
          alt: 'La vue 3D d’une maison avant le rendu IA',
          h: 'Rendu IA : de la vue 3D à la photo',
          p: 'Cadrez une vue en 3D et lancez le rendu. En une quinzaine de secondes, vous recevez une image photoréaliste qui conserve votre agencement, avec des matériaux, une lumière et une végétation réalistes. L’image en haut de la page est le rendu de la vue ci-contre.',
          list: [
            ['Tout compte connecté', 'peut lancer un rendu, avec ou sans filigrane'],
            ['Pro', 'les rendus sont toujours sans filigrane'],
            ['Confidentialité', 'seule l’image d’aperçu est envoyée, jamais votre fichier de plan ni les informations de votre compte'],
          ],
        },
        {
          alt: 'Plan modifiable avec pièces et meubles',
          h: 'Générateur de plans IA',
          p: 'Répondez à quelques questions (niveaux, chambres, salles de bain, surface, garage) et ajoutez le reste avec vos propres mots. Vous obtenez un plan meublé, modifiable comme n’importe quel projet, et vous pouvez demander des changements.',
          list: [
            ['Résultat modifiable', 'de vrais murs, portes, fenêtres et meubles'],
            ['Révision', 'décrivez ce qu’il faut changer et relancez la génération'],
            ['Avis de design par IA', 'demandez des conseils écrits sur votre agencement actuel'],
            ['Visite commentée', 'une visite de votre maison racontée à voix haute (Pro)'],
          ],
        },
      ],
      steps: [
        ['Connectez-vous', 'Les outils IA demandent un compte gratuit avec une connexion Google vérifiée.'],
        ['Décrivez votre maison', 'Remplissez le court formulaire et ajoutez vos souhaits avec vos propres mots.'],
        ['Modifiez le plan', 'Déplacez murs et meubles, ou demandez à l’IA de le revoir.'],
        ['Lancez le rendu', 'Passez en 3D et transformez la vue en image photoréaliste.'],
      ],
      compare: {
        kicker: 'Avant et après',
        heading: 'Du plan à la 3D',
        lead: 'Vous avez déjà un plan ? Importez-le au lieu de le décrire. Voici le dessin en noir et blanc d’une de nos maisons d’exemple et la vue 3D que HomeDesigner en a tirée : les murs ont été détectés automatiquement et les pièces ont reçu leur sol. Rien n’a été redessiné à la main.',
        beforeAlt: 'Plan de rez-de-chaussée en noir et blanc avec une pièce de vie, une chambre et une salle de bain',
        afterAlt: 'Le même plan dans la vue 3D de HomeDesigner, avec les murs et les sols des pièces, vu d’en haut',
        beforeCap: ['Avant', 'l’image du plan qui a été importée'],
        afterCap: ['Après', 'les murs et les pièces en 3D, prêts à recevoir portes, fenêtres et meubles'],
        note: 'La détection des murs est une analyse d’image, pas de l’IA générative. L’import ne demande aucun point. Vous ajoutez ensuite les portes, les fenêtres et les meubles.',
      },
      faq: [
        ['HomeDesigner a-t-il un générateur de plan de maison par IA ?', 'Oui. Dans le planificateur IA, choisissez le nombre de niveaux, de chambres et de salles de bain et la surface totale, indiquez si vous voulez un garage et des meubles, puis décrivez la maison avec vos mots. Vous obtenez un plan avec murs, portes et fenêtres qui s’ouvre comme un projet normal. La génération peut prendre jusqu’à une minute.'],
        ['Le plan de maison par IA est-il gratuit ?', 'L’appli se télécharge gratuitement, et dessiner, meubler ou importer un plan ne demande aucun point. Un plan IA coûte des points IA. Un nouveau compte avec une connexion Google vérifiée reçoit des points gratuits pour essayer ; ensuite, HomeDesigner Pro comprend davantage de points. Les plans à deux ou trois niveaux nécessitent HomeDesigner Pro.'],
        ['L’IA peut-elle partir de mon propre plan, en PDF ou en photo ?', 'C’est un autre outil. Le planificateur IA part de votre description, pas d’un fichier. Pour utiliser un plan existant, importez un PDF, une photo ou un scan : HomeDesigner détecte les murs automatiquement, vous réglez l’échelle avec la largeur réelle du plan, et il se transforme en pièces 3D. Les dessins nets en noir et blanc donnent les meilleurs résultats ; vous ajoutez vous-même portes, fenêtres et meubles.'],
        ['Peut-on construire à partir d’un plan généré par IA ?', 'Voyez-le comme une première ébauche. L’IA agence des pièces rectangulaires d’après vos réponses ; vous pouvez demander des modifications ou retoucher chaque mur vous-même. Ce n’est pas un plan d’exécution : faites vérifier tout projet de construction par un architecte ou un ingénieur.'],
        ['Combien coûtent les outils IA ?', 'Ils utilisent des points : un compte gratuit en reçoit au départ, et HomeDesigner Pro en comprend davantage. Tout le reste de HomeDesigner fonctionne sans points.'],
        ['Puis-je modifier un plan créé par l’IA ?', 'Oui. Le résultat est un projet HomeDesigner normal. Vous pouvez déplacer les murs, modifier les pièces, changer les meubles et voir le tout en 3D.'],
        ['Le rendu IA est-il fidèle à mon projet ?', 'Il conserve l’agencement, les murs et les meubles principaux de votre vue 3D et ajoute des matériaux et un éclairage réalistes. Il peut ajouter de petits détails décoratifs : voyez-le comme une impression d’ensemble, pas comme un dessin technique.'],
        ['Où vont mes images ?', 'Un rendu n’envoie que l’image d’aperçu au service de rendu. Un plan IA envoie vos réponses, et un avis de design par IA envoie une image du plan. La politique de confidentialité indique les services utilisés.'],
      ],
      card: ['Plans et rendus IA', 'Décrivez votre maison pour obtenir un plan, puis transformez la vue 3D en image photoréaliste.', 'Rendu IA photoréaliste d’une maison'],
    },
    es: {
      slug: 'planos-con-ia',
      nav: 'Diseño con IA',
      title: 'Planos de casas con IA — generador y renders | HomeDesigner',
      description:
        'Describe tu casa y obtén un plano editable, convierte la vista 3D en un render fotorrealista con IA y pide a un diseñador IA que revise tu distribución.',
      h1: ['Diseño de casas con IA', 'planos y renders'],
      sub: 'Describe con tus palabras la casa que quieres y obtén un plano que puedes editar. Después convierte la vista 3D en una imagen que parece una foto.',
      heroAlt: 'Render con IA de una casa amueblada vista en sección, con el salón, la cocina y el baño',
      kicker: 'Herramientas de IA en la app',
      heading: 'IA que crea proyectos reales',
      lead: 'Las herramientas de IA parten del plano en el que estás trabajando, así que el resultado es un proyecto real de HomeDesigner, con paredes y muebles que puedes mover, y no solo una imagen.',
      rows: [
        {
          alt: 'La vista 3D de una casa antes del render con IA',
          h: 'Render con IA: de la vista 3D a la foto',
          p: 'Encuadra una vista en 3D y envíala a renderizar. En unos quince segundos recibes una imagen fotorrealista que conserva tu distribución, con materiales, luz y vegetación realistas. La imagen de arriba es el render de la vista que ves aquí al lado.',
          list: [
            ['Cualquier cuenta con sesión iniciada', 'puede renderizar, con o sin marca de agua'],
            ['Pro', 'los renders salen siempre sin marca de agua'],
            ['Privacidad', 'solo se envía la imagen de vista previa, nunca el archivo del plano ni los datos de tu cuenta'],
          ],
        },
        {
          alt: 'Plano editable con habitaciones y muebles',
          h: 'Generador de planos con IA',
          p: 'Responde a unas pocas preguntas (plantas, dormitorios, baños, superficie, garaje) y añade lo demás con tus palabras. Obtienes un plano amueblado que se edita como cualquier otro proyecto, y puedes pedir cambios.',
          list: [
            ['Resultado editable', 'paredes, puertas, ventanas y muebles reales'],
            ['Pide cambios', 'describe qué cambiar y vuelve a generarlo'],
            ['Revisión de diseño con IA', 'pide consejos por escrito sobre tu distribución actual'],
            ['Visita guiada con voz', 'un recorrido narrado por tu casa (Pro)'],
          ],
        },
      ],
      steps: [
        ['Inicia sesión', 'Las herramientas de IA requieren una cuenta gratuita con inicio de sesión de Google verificado.'],
        ['Describe tu casa', 'Rellena el breve formulario y añade tus deseos con tus palabras.'],
        ['Edita el plano', 'Mueve paredes y muebles, o pide a la IA que lo revise.'],
        ['Renderízalo', 'Pasa al 3D y convierte la vista en una imagen fotorrealista.'],
      ],
      compare: {
        kicker: 'Antes y después',
        heading: 'Del plano al 3D',
        lead: '¿Ya tienes un plano? Impórtalo en lugar de describirlo. Este es el dibujo en blanco y negro de una de nuestras casas de ejemplo y la vista 3D que HomeDesigner creó a partir de él: las paredes se detectaron automáticamente y las habitaciones recibieron su suelo. Nada se redibujó a mano.',
        beforeAlt: 'Plano de planta baja en blanco y negro con un salón, un dormitorio y un baño',
        afterAlt: 'El mismo plano en la vista 3D de HomeDesigner, con paredes y suelos de las habitaciones, visto desde arriba',
        beforeCap: ['Antes', 'la imagen del plano que se importó'],
        afterCap: ['Después', 'las paredes y las habitaciones en 3D, listas para puertas, ventanas y muebles'],
        note: 'La detección de paredes es análisis de imagen, no IA generativa. La importación no necesita puntos. Las puertas, las ventanas y los muebles los añades tú después.',
      },
      faq: [
        ['¿HomeDesigner tiene un generador de planos de casas con IA?', 'Sí. En el planificador con IA eliges plantas, dormitorios, baños y superficie total, indicas si quieres garaje y muebles, y describes la casa con tus palabras. Obtienes un plano con paredes, puertas y ventanas que se abre como un proyecto normal. Generarlo puede tardar hasta un minuto.'],
        ['¿El generador de planos con IA es gratis?', 'La app se descarga gratis, y dibujar, amueblar o importar un plano no necesita puntos. Un plano con IA cuesta puntos de IA. Una cuenta nueva con inicio de sesión de Google verificado recibe puntos gratis para probarlo; después, HomeDesigner Pro incluye más puntos. Los planos de dos o tres plantas necesitan HomeDesigner Pro.'],
        ['¿Puede la IA partir de mi propio plano, en PDF o en foto?', 'Esa es otra herramienta. El planificador con IA parte de tu descripción, no de un archivo. Para usar un plano que ya tienes, importa un PDF, una foto o un escaneo: HomeDesigner detecta las paredes automáticamente, ajustas la escala con el ancho real del plano y se convierte en habitaciones en 3D. Los dibujos limpios en blanco y negro funcionan mejor; las puertas, las ventanas y los muebles los añades tú.'],
        ['¿Puedo construir con un plano generado por IA?', 'Tómalo como un primer borrador. La IA distribuye habitaciones rectangulares según tus respuestas; puedes pedir cambios o editar cada pared tú mismo. No es un plano de obra: pide a un arquitecto o ingeniero que revise todo lo que vayas a construir.'],
        ['¿Cuánto cuestan las herramientas de IA?', 'Usan puntos: una cuenta gratuita empieza con puntos gratis, y HomeDesigner Pro incluye más. Todo lo demás en HomeDesigner funciona sin puntos.'],
        ['¿Puedo editar un plano hecho por la IA?', 'Sí. El resultado es un proyecto normal de HomeDesigner. Puedes mover paredes, cambiar habitaciones, sustituir muebles y verlo en 3D.'],
        ['¿Cuánto se parece el render con IA a mi diseño?', 'Conserva la distribución, las paredes y los muebles principales de tu vista 3D y añade materiales e iluminación realistas. Puede añadir pequeños detalles decorativos, así que tómalo como una impresión, no como un dibujo técnico.'],
        ['¿Adónde van mis imágenes?', 'Un render envía solo la imagen de vista previa al servicio de renderizado. Un plano con IA envía tus respuestas, y la revisión de diseño con IA envía una imagen del plano. La política de privacidad indica los servicios que se utilizan.'],
      ],
      card: ['Planos y renders con IA', 'Describe tu casa para obtener un plano y convierte la vista 3D en una imagen fotorrealista.', 'Render fotorrealista con IA de una casa'],
    },
  },
  {
    // English only (EXEC cycle 50): no de/fr/es page, no hreflang to them, no link in their nav.
    // Copy: drafts/hd-landing-dxf-to-3d-2026-11-25.md, claims from research/hd-dxf-import-claims-2026-11-25.md §6.
    only: ['en'],
    hero: { src: 'plan-2d.webp', w: 1280, h: 823 },
    shots: [
      { src: 'import.webp', w: 640, h: 640 },
      { src: 'phone-2-plan2d.webp', w: 720, h: 1560, phone: true },
      { src: 'house-3d.webp', w: 1101, h: 782 },
    ],
    cardImg: { src: 'import.webp', w: 640, h: 640 },
    en: {
      slug: 'dxf-to-3d',
      nav: 'DXF to 3D',
      title: 'DXF Floor Plan to 3D Online, Free | HomeDesigner',
      description:
        'Import a DXF or DWG floor plan in your browser, or a DXF in the Android app. Walls, doors and room names come from the file, then walk through it in 3D. Free.',
      h1: ['DXF floor plan to 3D', 'free, in your browser'],
      sub: 'Import the DXF from your CAD app and HomeDesigner turns its lines into real walls, doors and rooms. One tap later you are walking through it in 3D.',
      heroAlt: 'A floor plan with walls, doors and room names in the HomeDesigner 2D editor',
      kicker: 'DXF and DWG import',
      heading: 'Your CAD drawing as a home you can walk through',
      lead: 'HomeDesigner reads the drawing itself, not a picture of it, so walls come in as real geometry you can edit, furnish and view in 3D. It works in the browser and in the Android app, with no credits needed.',
      rows: [
        {
          alt: 'A floor plan drawing with an import arrow',
          h: 'Real walls from your drawing',
          p: 'Choose a .dxf or .dwg file and HomeDesigner reads the geometry: lines, polylines, arcs and blocks. Before anything is placed, it shows how many walls it found and the scale it used.',
          list: [
            ['Double-line walls', 'become single walls with their measured thickness'],
            ['Units from the file', 'read and checked against a sensible building size'],
            ['Clutter left out', 'dimension lines and stray title blocks are skipped'],
          ],
        },
        {
          alt: 'A floor plan with doors, windows and room names in the 2D editor',
          h: 'Doors, windows and room names come with it',
          p: 'Layer names tell HomeDesigner which lines are walls, doors and windows, in English, German, French, Italian or Spanish. Room labels written on the plan become the room names.',
          list: [
            ['Doors and windows', 'from door and window layers and blocks'],
            ['Room names', 'taken from the text on your plan'],
            ['Storeys', 'named on layers are imported as stacked floors'],
          ],
        },
        {
          alt: 'A floor plan shown as a furnished 3D house',
          h: 'Then see it in 3D',
          p: 'After the import you are in the 2D editor. Switch to 3D with one tap, walk through the rooms, and furnish them to scale before anything is built or bought.',
          list: [
            ['Walk-through 3D', 'on your phone or in the browser'],
            ['Edit after import', 'move walls, add openings, change rooms'],
            ['Export', 'PNG for free, PDF and DXF export in HomeDesigner Pro'],
          ],
        },
      ],
      steps: [
        ['Open HomeDesigner', 'Start the web app in your browser, or the Android app.'],
        ['Import your plan', 'Tap "Import a 2D plan" and pick the .dxf or .dwg. In the browser you can also drag the file in.'],
        ['Check and import', 'Look over the walls, scale and floors found, then import.'],
        ['Switch to 3D', 'One tap takes you from the plan to a 3D walk-through.'],
      ],
      faq: [
        ['Is importing a DXF free?', 'Yes. The import uses no credits and runs on your own device. Your first project is free whichever way you start it; a second project needs HomeDesigner Pro, which also adds PDF and DXF export.'],
        ['Can I import a DWG file?', 'Yes. HomeDesigner converts a DWG to DXF in the browser before importing it. If a file can\'t be converted, save it as DXF from your CAD program and import that.'],
        ['What in my drawing is imported?', 'Lines, polylines, arcs, circles and blocks, plus text for room names. Splines, hatches, dimension objects and 3D objects are left out: HomeDesigner builds a 2D plan and raises the walls to a standard height.'],
        ['Does it work on Android?', 'Yes. The Android app has the same importer as the web app. Pick the file from your phone\'s files; in the browser you can also drag and drop it.'],
      ],
      card: ['DXF to 3D', 'Import a DXF or DWG floor plan and walk through it in 3D.', 'A floor plan drawing with an import arrow'],
    },
  },
  {
    // English only (EXEC cycles 72/75). Copy: drafts/hd-pdf-floor-plan-to-3d-copy-2026-11-25.md with EXEC's two FAQ fixes;
    // claims from research/hd-pdf-import-claims-2026-11-25.md §3 only.
    only: ['en'],
    // Not in the top nav: an 8th English link overflows the header at 1011 px and from 1200 px (25 Nov). Footer and More only.
    inHeader: false,
    hero: { src: 'plan-2d.webp', w: 1280, h: 823 },
    shots: [
      { src: 'import.webp', w: 640, h: 640 },
      { src: 'phone-2-plan2d.webp', w: 720, h: 1560, phone: true },
      { src: 'house-3d.webp', w: 1101, h: 782 },
    ],
    cardImg: { src: 'import.webp', w: 640, h: 640 },
    en: {
      slug: 'pdf-floor-plan-to-3d',
      nav: 'PDF plan to 3D',
      title: 'PDF Floor Plan to 3D Online, Free | HomeDesigner',
      description:
        'Import a PDF, scan or image of your floor plan. HomeDesigner detects the walls and creates the rooms, then you walk through it in 3D. Free.',
      h1: ['PDF floor plan to 3D', 'free, in your browser'],
      sub: 'Bring in the PDF or a clear, straight-on photo of your plan. HomeDesigner finds the walls for you, builds the rooms, and then you can walk through it in 3D.',
      heroAlt: 'A floor plan with walls, rooms and dimensions in the HomeDesigner 2D editor',
      kicker: 'PDF and image import',
      heading: 'From the plan you already have to a home you can walk through',
      lead: 'No need to redraw a plan line by line. Import it, check the walls HomeDesigner found, and start editing. No account needed to import, and no credits.',
      rows: [
        {
          alt: 'A floor plan drawing with an import arrow',
          h: 'Walls detected automatically',
          p: 'Choose a PDF, PNG or JPG of your floor plan. HomeDesigner traces the walls, at any angle, not just straight up-and-down, and shows them over your plan before anything is placed.',
          list: [
            ['Scanned or exported PDFs', 'both work, as do PNG and JPG images'],
            ['Preview first', 'see every wall it found before you import'],
            ['Adjust if needed', 'change the sensitivity for faint or busy plans'],
          ],
        },
        {
          alt: 'A floor plan with rooms in the 2D editor on a phone',
          h: 'Rooms and scale, ready to edit',
          p: 'Set the real width of the plan and the dimensions come out to scale. Rooms are created from the walls automatically, so you can start moving walls, adding doors and windows, and furnishing right away.',
          list: [
            ['To scale', 'set the plan width once, everything follows'],
            ['Rooms built for you', 'from the walls that were found'],
            ['Faint plan', 'keep it as a tracing background and draw over it'],
          ],
        },
        {
          alt: 'A floor plan shown as a furnished 3D house',
          h: 'Then walk through it in 3D',
          p: 'After the import you are in the 2D editor. Switch to 3D, walk through the rooms, and try furniture to scale before anything is built or bought.',
          list: [
            ['Walk-through 3D', 'on your phone or in the browser'],
            ['Private tracing', 'the plan is traced in your browser; it is not sent to a server for tracing'],
            ['Export', 'PNG for free, PDF and DXF export in HomeDesigner Pro'],
          ],
        },
      ],
      steps: [
        ['Open HomeDesigner', 'Start the web app in your browser, or the Android app.'],
        ['Import your plan', 'Tap "Import a 2D plan" and pick your PDF or image.'],
        ['Set the scale and check', 'Enter the plan\'s real width, look over the walls found, then import.'],
        ['Switch to 3D', 'Your plan is in the 2D editor; one tap takes you to the 3D walk-through.'],
      ],
      faq: [
        ['Is importing a PDF floor plan free?', 'Yes. Importing and tracing are free, use no credits, and need no account. Your first project is free whichever way you start it; a second project needs HomeDesigner Pro, which also adds PDF and DXF export.'],
        ['Can I use a photo of a paper plan?', 'Yes, if it is a clear, straight-on photo or scan with even light. Photos taken at an angle give slanted walls. iPhone photos saved as HEIC need to be saved as JPG first.'],
        ['My PDF has several pages. Which one is imported?', 'The first page. If your floor plan is on a later page, save that page as its own PDF or image and import that.'],
        ['Are doors, windows and room names imported?', 'From a PDF or image, HomeDesigner imports the walls and builds the rooms; you add doors, windows and names in the editor. If you have the plan as a DXF (or DWG in the browser), import that instead: it brings in exact geometry with doors, windows and room names.'],
        ['Is my plan sent to a server for tracing?', 'The plan is traced in your browser; it is not sent to a server for tracing.'],
      ],
      card: ['PDF plan to 3D', 'Import a PDF or a straight-on photo of your plan and walk through it in 3D.', 'A floor plan drawing with an import arrow'],
    },
  },
];

// French puts a space before : ; ? ! and a line must never break there, so the
// copy above is typed with ordinary spaces and they become no-break spaces here.
const NBSP = ' ';
const frenchSpacing = (v) => {
  if (typeof v === 'string') return v.replace(/ ([:;?!»])/g, `${NBSP}$1`).replace(/« /g, `«${NBSP}`);
  if (Array.isArray(v)) return v.map(frenchSpacing);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, frenchSpacing(x)]));
  return v;
};
/**
 * /house-design/ (EXEC, 16 Dec 2026): an English-only page in the topic layout, built
 * like /3d-home-design/. It is not in TOPICS, so it is in no header, footer or menu;
 * its card shows only in the "More in HomeDesigner" list of the pages in `moreOn`.
 */
const HOUSE_DESIGN = {
  only: ['en'],
  moreOn: ['floor-plan-maker', '3d-home-design'],
  hero: { src: 'house-3d.webp', w: 1101, h: 782 },
  shots: [
    { src: 'plan-2d.webp', w: 1280, h: 823 },
    { src: 'phone-3-view3d.webp', w: 720, h: 1560, phone: true },
  ],
  en: {
    slug: 'house-design',
    nav: 'House design',
    more: ['House design app', 'Plan the whole house: draw or import the floor plan, lay out every room to scale and walk through it in 3D.'],
    title: 'House Design App — Plan a House in 2D & 3D | HomeDesigner',
    description:
      'Free house design app: draw or import your house plan, lay out every room to scale, furnish it and walk through the house in 3D. On Android and in your browser.',
    h1: ['House design app', 'from floor plan to 3D'],
    sub: 'HomeDesigner is a free house designer for your phone and browser. Draw the plan or import the one you have, lay out every room to scale, and walk through the house in 3D.',
    heroAlt: 'A furnished single-storey house in 3D with a deck, parasol and garden',
    kicker: 'House design, step by step',
    heading: 'Plan the whole house, not just one room',
    lead: 'Start with the walls. Type exact lengths or import a PDF or photo of a plan, and HomeDesigner works out the rooms and their areas. Then add doors and windows, furnish each room, and see the house take shape in 3D.',
    rows: [
      {
        alt: 'A furnished house floor plan with room names, areas and dimensions in the HomeDesigner editor',
        h: 'Draw or import your house plan',
        p: 'Sketch walls with your finger or mouse and type the exact length, or start from a PDF or photo of a plan you already have.',
        list: [
          ['To scale', 'exact wall lengths and room areas'],
          ['Doors and windows', 'drop them into any wall'],
          ['Sample homes', "start from a ready plan if you don't have one"],
        ],
      },
      {
        alt: '3D view of a house on a phone',
        h: 'Design every room in 3D',
        p: 'Furnish the living room, bedrooms, kitchen and bathroom, pick floors and wall colours, and switch to 3D with one tap to walk through the house.',
        list: [
          ['Dollhouse and walk-through views', 'see it from above or from inside'],
          ['Roofs, stairs and several storeys', 'for whole-house designs (more storeys with Pro)'],
          ['Sunlight', 'set the time of day and see the light change'],
        ],
      },
    ],
    steps: [
      ['Draw or import the plan', 'Type wall lengths, or import a PDF or photo of your plan.'],
      ['Lay out the rooms', 'HomeDesigner finds the rooms and shows their areas.'],
      ['Furnish and decorate', 'Add furniture, floors and wall colours to every room.'],
      ['Walk through it in 3D', 'Switch to 3D and save a picture of any view.'],
    ],
    faq: [
      ['Is HomeDesigner a free house design app?', 'Yes. Drawing the plan, furnishing it and the 3D view are free, on Android and in the web app. On the web, free 3D lasts 3 minutes. Pro adds several storeys, the full catalog, PDF export, watermark-free images, and lets you keep as many projects as you like.'],
      ['Can I import the house plan I already have?', 'Yes. Import a PDF or a photo of the plan and HomeDesigner traces the walls for you, then adjust the lengths to match your measurements.'],
      ['Can I design a house with more than one floor?', 'Yes, with Pro. Add upper floors and basements, connect them with stairs, and move between them in 3D.'],
      ['Does it work on my phone?', 'Yes. HomeDesigner runs on Android and in your browser on a phone, tablet or computer.'],
    ],
  },
};

LANGS.fr = frenchSpacing(LANGS.fr);
for (const topic of TOPICS) if (topic.fr) topic.fr = frenchSpacing(topic.fr);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Site path of a language's landing page, and of a topic page in that language. */
const homePath = (code) => `${LANGS[code].dir}/`;
const topicPath = (topic, code) => `${LANGS[code].dir}/${topic[code].slug}/`;
/** Whether a topic has a page in a language: all four, unless `only` names a few (e.g. the English-only DXF page). */
const has = (topic, code) => !topic.only || topic.only.includes(code);
/** The topics a language has pages for, in nav order. */
const topicsIn = (code) => TOPICS.filter((t) => has(t, code));
const playUrl = (code) => esc(PLAY + (locale(code).hl ? `&hl=${locale(code).hl}` : ''));
/** The first sentence of a paragraph, with its full stop. */
const firstSentence = (s) => s.split(/(?<=[.!?])\s/)[0];

/**
 * A topic's card in the "More in HomeDesigner" list of the other pages: its H1's first line and the
 * first sentence of its sub, unless the topic pins the card with `more`. Two topics pin it since the
 * 5 Dec 2026 retitles (EXEC cycle 600), which were to change those two pages and no other; delete a
 * `more` line and the card follows the page again.
 */
const moreCard = (t, code) => t[code].more ?? [t[code].h1[0], firstSentence(t[code].sub)];

const ld = (objects) => objects.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n  ');

const img = (i, alt, lazy = true) =>
  `<img src="/assets/${i.src}" alt="${esc(alt)}" width="${i.w}" height="${i.h}"${lazy ? ' loading="lazy"' : ''} />`;

/**
 * <head> for one page. `paths` maps each language to this page's address in
 * that language; every version lists all of them, itself included, and English
 * is x-default. A page with no English version (a LANDINGS page in another
 * language) names only itself and gets no x-default.
 */
function head(code, { title, description, paths, jsonLd, interactive }) {
  const lang = locale(code);
  const self = ORIGIN + paths[code];
  return `<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${self}" />
  ${Object.keys(paths).map((c) => `<link rel="alternate" hreflang="${c}" href="${ORIGIN}${paths[c]}" />`).join('\n  ')}${paths.en ? `\n  <link rel="alternate" hreflang="x-default" href="${ORIGIN}${paths.en}" />` : ''}
  <link rel="icon" type="image/png" href="/assets/brand-icon.png" />
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="HomeDesigner" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${self}" />${lang.ogLocale ? `\n  <meta property="og:locale" content="${lang.ogLocale}" />` : ''}
  <meta property="og:image" content="${ORIGIN}/assets/og-banner.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="theme-color" content="#0a0d14" />
  <link rel="stylesheet" href="/assets/site.css" />
  <link rel="stylesheet" href="/assets/site-menu.css" />${interactive ? '\n  <link rel="stylesheet" href="/assets/room-starter.css" />' : ''}
  ${ld(jsonLd)}
</head>`;
}

// The /floor-plans/ hub in the footer of the English pages (S1, 28 Nov 2026). "Floor
// plans" already names /floor-plan-maker/, so the library is "House plans". The
// other languages have no such pages and get no link. Footer only: the header
// links are hidden under 1011 px, and an eighth one pushes the buttons off the row.
const HOUSE_PLANS_NAV = 'House plans';
// "Start from a ready plan" on /floor-plan-maker/ and /3d-home-design/; the same
// block is written by hand in site/index.html. Keep the two in step.
const READY_PLAN_TOPICS = ['floor-plan-maker', '3d-home-design'];
const READY_PLANS = ['3-bedroom-house-plan-13x9m', 'small-house-plan-2-bedroom-9x8m', 'barndominium-3-bedroom-18x12m', 'ranch-house-plan-3-bedroom-20x10m'];
function readyPlans() {
  const plans = READY_PLANS.map((slug) => {
    const plan = FLOOR_PLANS.find((p) => p.slug === slug);
    if (!plan) throw new Error(`READY_PLANS: no floor plan "${slug}"`);
    return plan;
  });
  return `
    <section class="block" id="ready-plans" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">Ready-made house plans</span>
        <h2 class="title">Start from a ready plan</h2>
        <p class="lead">Open a finished house plan with every room size in metres and feet, then move the walls and furnish it in 3D. Free to start.</p>
        <div class="features plans">
          ${plans.map((p) => `<a class="feature" href="${fpPath(p)}">
            <div class="shot wide">${fpImg(p.images.view3d, `${p.h1} in 3D`)}</div>
            <div class="body"><h3>${esc(p.h1)}</h3><p>${esc(`${fpFacts(p).slice(0, 2).join(', ')}, ${fpArea(p)}`)}</p></div>
          </a>`).join('\n          ')}
        </div>
        <p class="plans-all"><a href="${FLOOR_PLANS_PATH}">See all ${FLOOR_PLANS.length} house plans →</a></p>
      </div>
    </section>
`;
}

// The kitchen-layout hub in the footer of the home pages (A5, 29 Nov 2026): /,
// /fr/ and /de/ did not link to it. The words are the hub's own title up to the
// colon. Spanish has no hub and gets no link. Home pages only; site/index.html
// carries the English link by hand.
// de keeps one word ("Küchenformen") so the 1280 px footer stays on one row (EXEC cycle 405).
const KITCHEN_HUB_NAV_SHORT = { de: 'Küchenformen' };
const kitchenHubNav = (code) => KITCHEN_HUB_NAV_SHORT[code] ?? klText(code, KITCHEN_HUB[code]).title.split(':')[0].trim();
const kitchenHubLink = (code) => (KITCHEN_HUB[code] ? `      <a href="${KITCHEN_HUB[code].path}">${esc(kitchenHubNav(code))}</a>\n` : '');

// The site menu at the left of every header (14 Dec 2026, the Boss: "a hamburger menu top left
// of the page that makes site navigation easier"). The header links hide under 1011 px, so
// on phones and small laptops this is the only way round the site. Style and behaviour:
// site/assets/site-menu.css and site-menu.js. site/index.html and site/buy/index.html carry
// the English menu by hand: keep them in step with MENU_EN.
const APP_STORE = 'https://apps.apple.com/app/home-designer-floor-plans-3d/id6845379900';
const MENU_UI = {
  en: { menu: 'Menu', tools: 'Design tools', home: 'Home', community: 'Community', learnMore: 'Learn more' },
  de: { menu: 'Menü', tools: 'Planer', home: 'Startseite', community: 'Community', learnMore: 'Mehr erfahren' },
  fr: { menu: 'Menu', tools: 'Outils', home: 'Accueil', community: 'Communauté', learnMore: 'En savoir plus' },
  es: { menu: 'Menú', tools: 'Herramientas', home: 'Inicio', community: 'Comunidad', learnMore: 'Más información' },
  'pt-BR': { menu: 'Menu', tools: 'Ferramentas', home: 'Início', community: 'Comunidade', learnMore: 'Saiba mais' },
};
const MENU_EN = [
  ['Design tools', [
    ['Floor plan maker', '/floor-plan-maker/'],
    ['3D home design', '/3d-home-design/'],
    ['Kitchen planner', '/kitchen-planner/'],
    ['Room planner', '/room-planner/'],
    ['Bedroom planner', '/bedroom-planner/'],
    ['Living room layout', '/living-room-layout/'],
    ['AI plans and renders', '/ai-home-design/'],
  ]],
  ['Plans and ideas', [
    ['House plans', '/floor-plans/'],
    ['Kitchen layouts', '/kitchen-layouts/'],
    ['Compare floor plan apps', '/compare/'],
  ]],
  ['Import and export', [
    ['Upload a floor plan', '/upload-floor-plan-free/'],
    ['PDF floor plan to 3D', '/pdf-floor-plan-to-3d/'],
    ['DXF to 3D', '/dxf-to-3d/'],
    ['DWG to 3D', '/dwg-to-3d/'],
    ['Export a plan as an image', '/floor-plan-export-free/'],
  ]],
];
/** The menu's link groups in a language: [heading, [[label, href], ...]][]. `own`: a landing page outside LANGS ([label, path]). */
function menuGroups(code, own) {
  if (code === 'en') return MENU_EN;
  const m = MENU_UI[code];
  if (!LANGS[code]) return [[m.tools, [own]]];
  const links = [[m.home, homePath(code)], ...topicsIn(code).map((t) => [t[code].nav, topicPath(t, code)])];
  if (KITCHEN_HUB[code]) links.push([kitchenHubNav(code), KITCHEN_HUB[code].path]);
  return [[m.tools, links]];
}
function siteMenu(code, own) {
  const { ui, name } = locale(code);
  const m = MENU_UI[code];
  const a = ([label, href]) => `<a href="${esc(href)}">${esc(label)}</a>`;
  const groups = menuGroups(code, own).map(([h, links]) => `
          <h2>${esc(h)}</h2>
          ${links.map(a).join('\n          ')}`).join('');
  const langs = LANGS[code] || code === 'en'
    ? Object.entries(LANGS).map(([c, l]) => `<a href="${homePath(c)}" hreflang="${c}" lang="${c}">${esc(l.name)}</a>`)
    : [`<a href="${esc(own[1])}" hreflang="${code}" lang="${code}">${esc(name)}</a>`, `<a href="/" hreflang="en" lang="en">English</a>`];
  return `<details class="site-menu">
        <summary aria-label="${esc(m.menu)}" title="${esc(m.menu)}"><svg class="bars" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><svg class="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></summary>
        <nav class="site-menu-panel" aria-label="${esc(m.menu)}">
          <a class="site-menu-cta" href="/app/">${esc(ui.openApp)}</a>${groups}
          <h2>HomeDesigner</h2>
          ${code === 'en' ? '<a href="/">Home</a>\n          ' : ''}<a href="/buy/">Pro</a>
          <a href="/community/">${esc(m.community)}</a>
          <a href="${playUrl(code)}" target="_blank" rel="noopener">Google Play</a>
          <a href="${APP_STORE}" target="_blank" rel="noopener">App Store</a>
          <h2>${esc(ui.language)}</h2>
          <div class="site-menu-langs">${langs.join('')}</div>
        </nav>
      </details>
      <script src="/assets/site-menu.js" defer></script>`;
}

function header(code, current) {
  const { ui } = LANGS[code];
  return `  <header>
    <div class="wrap nav">
      ${siteMenu(code)}
      <a class="logo" href="${homePath(code)}"><img src="/assets/brand-icon.png" alt="" width="32" height="32" />HomeDesigner</a>
      <nav class="links">
        ${topicsIn(code).filter((t) => t.inHeader !== false).map((t) => `<a href="${topicPath(t, code)}"${t === current ? ' aria-current="page"' : ''}>${esc(t[code].nav)}</a>`).join('\n        ')}
        <a href="/buy/">Pro</a>
      </nav>
      <span class="spacer"></span>
      <a class="btn" href="${playUrl(code)}" target="_blank" rel="noopener">${esc(ui.playShort)}</a>
      <a class="btn primary" href="/app/">${esc(ui.openApp)}</a>
    </div>
  </header>`;
}

const APP_STORE_BADGES = {
  en: { src: '/assets/app-store-badge.svg', w: 120 },
  de: { src: '/assets/app-store-badge-de.svg', w: 120 },
  fr: { src: '/assets/app-store-badge-fr.svg', w: 127 },
  es: { src: '/assets/app-store-badge-es.svg', w: 120 },
  pt: { src: '/assets/app-store-badge-pt.svg', w: 120 },
};
const playBadge = (code, lazy) => {
  const { ui, badge = { src: '/assets/google-play-badge.png', w: 734, h: 219 } } = locale(code);
  // Apple's own badge in the page's language (toolbox.marketingtools.apple.com, black), next to Play (14 Dec 2026).
  const apple = APP_STORE_BADGES[code.slice(0, 2)] ?? APP_STORE_BADGES.en;
  return `<span class="stores"><a href="${playUrl(code)}" target="_blank" rel="noopener" aria-label="${esc(ui.playAria)}"><img class="play-badge" src="${badge.src}" alt="${esc(ui.play)}" width="${badge.w}" height="${badge.h}"${lazy ? ' loading="lazy"' : ''} /></a><a href="${APP_STORE}" target="_blank" rel="noopener" aria-label="${esc(ui.appStoreAria)}"><img class="app-store-badge" src="${apple.src}" alt="${esc(ui.appStore)}" width="${apple.w}" height="40"${lazy ? ' loading="lazy"' : ''} /></a></span>`;
};

function getTheApp(code) {
  const { ui } = locale(code);
  return `    <section class="block" style="padding-top:0">
      <div class="wrap">
        <div class="get">
          <h2>${esc(ui.getTitle)}</h2>
          <p>${esc(ui.getText)}</p>
          <div class="ctas">
            ${playBadge(code, true)}
            <a class="btn" href="/app/">${esc(ui.getButton)}</a>
          </div>
        </div>
      </div>
    </section>`;
}

// The two English-only pages with their own layout, in the footer of every generated
// English page (EXEC cycle 616). Like the house-plans hub, the other languages have no
// such pages and get no link. The paths are written out because UPLOAD_FREE and
// EXPORT_FREE are defined further down; the generator checks they still match.
const SOLO_FOOTER_LINKS = [
  ['/upload-floor-plan-free/', 'Upload a plan'],
  ['/floor-plan-export-free/', 'Export as image'],
];

/** Footer, ending with the same page in the other languages. `home`: a landing page, which also links the kitchen-layout hub. */
function footer(code, paths, home = false) {
  const { ui } = LANGS[code];
  return `  <footer>
    <div class="wrap row">
      <span>© ${COPYRIGHT_YEAR} HomeDesigner</span>
      <span class="spacer"></span>
      ${topicsIn(code).map((t) => `<a href="${topicPath(t, code)}">${esc(t[code].nav)}</a>`).join('\n      ')}
${code === 'en' ? `      <a href="${FLOOR_PLANS_PATH}">${HOUSE_PLANS_NAV}</a>\n${SOLO_FOOTER_LINKS.map(([path, nav]) => `      <a href="${path}">${esc(nav)}</a>\n`).join('')}      <a href="${COMPARE_PATH}">Compare apps</a>\n` : ''}${home ? kitchenHubLink(code) : ''}      <a href="/buy/">Pro</a>
      <a href="/privacy">${esc(ui.privacy)}</a>
      <a href="/terms/">${esc(ui.terms)}</a>
    </div>
    <nav class="wrap langs" aria-label="${esc(ui.language)}">
      ${Object.keys(paths).map((c) => `<a href="${paths[c]}" hreflang="${c}" lang="${c}"${c === code ? ' aria-current="page"' : ''}>${LANGS[c].name}</a>`).join(' ·\n      ')}
    </nav>
  </footer>`;
}

function renderTopic(topic, code) {
  const interactive = topic.en.slug === 'room-planner';
  const { ui, colon } = LANGS[code];
  const page = topic[code];
  const kitchen = page.starter && KITCHEN_LAYOUTS.find(layout => layout.slug === page.starter);
  const start = kitchen ? `#kitchen=${kitchen.slug}` : ['pdf-floor-plan-to-3d', 'dxf-to-3d'].includes(page.slug) ? '&amp;start=import' : '';
  const appLink = `/app/${code === 'en' ? `?utm_source=seo&amp;utm_campaign=${page.slug}` : ''}${start}`;
  const preview = kitchen
    ? `<a href="${appLink}" aria-label="Edit the U-shaped kitchen in 3D">${fpImg(kitchen.images.view3d, page.heroAlt, false)}</a>`
    : img(topic.hero, page.heroAlt, interactive);
  const paths = Object.fromEntries(CODES.filter((c) => has(topic, c)).map((c) => [c, topicPath(topic, c)]));
  const others = [...topicsIn(code).filter((t) => t !== topic), ...(code === 'en' && HOUSE_DESIGN.moreOn.includes(page.slug) ? [HOUSE_DESIGN] : [])];
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'HomeDesigner', item: ORIGIN + homePath(code) },
        { '@type': 'ListItem', position: 2, name: page.nav, item: ORIGIN + paths[code] },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: code,
      mainEntity: page.faq.map(([q, a]) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ];
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: page.title, description: page.description, paths, jsonLd, interactive })}
<body>
${header(code, topic)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="${homePath(code)}">HomeDesigner</a> › ${esc(page.nav)}</p>
        <h1>${esc(page.h1[0])}<br /><span class="accent">${esc(page.h1[1])}</span></h1>
        <p class="sub">${esc(page.sub)}</p>${interactive ? roomStarter(code) : ''}${topic.en.slug === 'kitchen-planner' && ['de', 'fr'].includes(code) ? furnishedLinks(code) : ''}
        <div class="ctas">
          ${playBadge(code, false)}
          <a class="btn primary" href="${appLink}">${kitchen ? 'Edit this kitchen free →' : esc(ui.tryIt)}</a>
        </div>
${code === 'en' ? guideLinks(page.slug) + '\n' : ''}        <div class="hero-shot">${preview}</div>
      </div>
    </section>${code === 'en' ? topicExample(page.slug, fpImg) : ''}

    <section class="block">
      <div class="wrap">
        <span class="kicker">${esc(page.kicker)}</span>
        <h2 class="title">${esc(page.heading)}</h2>
        <p class="lead">${esc(page.lead)}</p>
${topic.en.slug === 'kitchen-planner' && KITCHEN_HUB[code] ? `        <p class="lead"><a href="${KITCHEN_HUB[code].path}">${esc(klText(code, KITCHEN_HUB[code]).title)}</a></p>
` : ''}${page.rows
  .map(
    (r, i) => `        <div class="split">
          <div class="pic${topic.shots[i].phone ? ' phone' : ''}">${img(topic.shots[i], r.alt)}</div>
          <div>
            <h3>${esc(r.h)}</h3>
            <p>${esc(r.p)}</p>
            <ul>
              ${r.list.map(([b, t]) => `<li><b>${esc(b + colon)}</b> ${esc(t)}</li>`).join('\n              ')}
            </ul>
          </div>
        </div>`,
  )
  .join('\n')}
      </div>
    </section>
${topic.compare && page.compare ? `
    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(page.compare.kicker)}</span>
        <h2 class="title">${esc(page.compare.heading)}</h2>
        <p class="lead">${esc(page.compare.lead)}</p>
        <div class="compare">
          <figure>${img(topic.compare.before, page.compare.beforeAlt)}<figcaption><b>${esc(page.compare.beforeCap[0] + colon)}</b> ${esc(page.compare.beforeCap[1])}</figcaption></figure>
          <figure>${img(topic.compare.after, page.compare.afterAlt)}<figcaption><b>${esc(page.compare.afterCap[0] + colon)}</b> ${esc(page.compare.afterCap[1])}</figcaption></figure>
        </div>
        <p class="compare-note">${esc(page.compare.note)}</p>
      </div>
    </section>
` : ''}${code === 'en' && READY_PLAN_TOPICS.includes(page.slug) ? readyPlans() : ''}
    <section class="block band">
      <div class="wrap">
        <span class="kicker">${esc(ui.howKicker)}</span>
        <h2 class="title">${esc(ui.howTitle)}</h2>
        <div class="steps">
          ${page.steps.map(([h, p]) => `<div class="step"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <span class="kicker">${esc(ui.faqKicker)}</span>
        <h2 class="title">${esc(ui.faqTitle)}</h2>
        <div class="faq">
          ${page.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(ui.more)}</span>
        <div class="more">
          ${others.map((t) => `<a href="${topicPath(t, code)}"><b>${esc(moreCard(t, code)[0])}</b><span>${esc(moreCard(t, code)[1])}</span></a>`).join('\n          ')}
        </div>
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths)}
</body>
</html>
`;
}

/** The AI topic, which every home page links to from its first section. */
const AI_TOPIC = TOPICS.find((t) => t.en.slug === 'ai-home-design');

/** A language's landing page: what the app is, and a card for each topic. */
function renderHome(code) {
  const { ui, home } = LANGS[code];
  const paths = Object.fromEntries(CODES.map((c) => [c, homePath(c)]));
  const self = ORIGIN + paths[code];
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': self,
      url: self,
      name: home.title,
      description: home.description,
      inLanguage: code,
      // The WebSite node is declared on the English home page.
      isPartOf: { '@id': `${ORIGIN}/#site` },
    },
  ];
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: home.title, description: home.description, paths, jsonLd })}
<body>
${header(code, null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <h1>${esc(home.h1[0])}<br /><span class="accent">${esc(home.h1[1])}</span></h1>
        <p class="sub">${esc(home.sub)}</p>
        <div class="ctas">
          ${playBadge(code, false)}
          <a class="btn primary" href="/app/">${esc(ui.tryIt)}</a>
        </div>
        <p class="hero-link"><a href="${topicPath(AI_TOPIC, code)}">${esc(home.aiLink)}</a></p>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <span class="kicker">${esc(home.kicker)}</span>
        <h2 class="title">${esc(home.heading)}</h2>
        <div class="features">
${topicsIn(code).map((t) => {
  const [title, text, alt] = t[code].card;
  return `          <a class="feature" href="${topicPath(t, code)}">
            <div class="shot">${img(t.cardImg, alt)}</div>
            <div class="body"><h3>${esc(title)}</h3><p>${esc(text)}</p><span class="go">${esc(MENU_UI[code].learnMore)} <span aria-hidden="true">→</span></span></div>
          </a>`;
}).join('\n')}
        </div>
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths, true)}
</body>
</html>
`;
}

// /upload-floor-plan-free/ (EXEC cycles 584-600, 5 Dec 2026): English only, its own
// layout (ordered steps, a free/Pro list, the AI section, a price table), so it is not
// a TOPICS entry and is in no nav, footer or "More" list. Copy is final:
// drafts/hd-free-import-copy-2026-12-05.md §2 and §7a, plus FAQ version A from
// drafts/hd-seo-titles-2026-12-05.md §3 (swap in version B when feet reach the import
// slider). The competitor prices were read on the linked pages on the date shown; re-read
// them before changing `checked`. No HomeDesigner price is quoted here.
const UPLOAD_FREE = {
  path: '/upload-floor-plan-free/',
  updated: '2026-12-05',
  crumb: 'Upload a floor plan',
  title: 'Floor Plan to 3D Model: Upload a PDF Free | HomeDesigner',
  description:
    'Upload a PDF, photo, DXF or DWG floor plan. HomeDesigner traces the walls and shows your home in 3D. Free in your browser, no account needed.',
  h1: ['Upload your floor plan free', 'and see it in 3D'],
  intro:
    "Have a floor plan as a PDF, a scan or a photo from your phone? Upload it to HomeDesigner and the walls are traced for you. Set the scale from one length you know, fix any wall with a tap, then walk through your home in 3D. It runs in your browser and on iPhone, iPad and Android, and you don't need an account to start.",
  cta: ['Upload a plan', '/app/?utm_source=seo&utm_campaign=upload-free&start=import'],
  howTitle: 'How it works',
  steps: [
    ['Upload your plan', 'Choose a PDF, photo or DXF file. In the browser you can also open a DWG.'],
    ['Set the scale', "Enter one real length, such as a wall or the plan's width, and every measurement follows."],
    ['Check the walls', "Auto-trace draws them. Move, delete or redraw any wall that's off."],
    ['Furnish and view in 3D', 'Add doors, windows and furniture, then switch to 3D and walk through.'],
  ],
  freeTitle: "What's free and what's Pro",
  free: [
    ['Free:', 'importing and tracing your plan, drawing and editing walls, the core furniture catalog, 3D walk-through, PNG export (with a HomeDesigner watermark). On the web, free 3D lasts 3 minutes. No points are used for import.'],
    ['Pro:', 'more than one project (including a second imported plan), several floors, the full catalog, PDF/DXF export and watermark-free images.'],
  ],
  ai: {
    title: 'AI floor plans, with no subscription',
    lead: 'Describe your home and HomeDesigner\'s AI draws a floor plan you can edit wall by wall. Then ask the AI for changes in plain words, like "move the sofa to the window" or "add a second bathroom".',
    list: [
      ['Free points cover one AI plan or three AI changes.', "You get them when you sign in with Google (a free account; importing and drawing don't need one)."],
      ['No subscription needed for AI.', "HomeDesigner Pro includes more AI points, and Pro is also sold as a one-time purchase. Point packs for Pro owners don't renew."],
      ['', "You don't need Pro to try the AI: the free points are enough for a first plan."],
    ],
    cta: ['Try an AI plan', '/app/?utm_source=seo&utm_campaign=upload-free-ai'],
  },
  prices: {
    title: 'How plan import is priced elsewhere',
    checked: '(checked 5 Dec 2026)',
    cols: ['App', 'Plan upload / conversion', 'Paid plan'],
    rows: [
      ['HomeDesigner', null, 'Free in your project, no points', 'Pro for more projects and floors'],
      ['Planner 5D', 'https://planner5d.com/pricing', '"Upload a plan" is part of Premium', 'Premium $59.99 billed yearly'],
      ['RoomSketcher', 'https://roomsketcher.com/pricing', '1 free AI floor plan conversion', 'Pro $12/month, billed $144 yearly'],
      ['Coohom', 'https://www.coohom.com/pricing', 'Free plan: 1 floor-plan import a month', 'Pro €300 billed yearly (€25/month), unlimited import'],
    ],
    note: "Prices as shown on each company's pricing page on 5 December 2026, in the currency the page showed (USD for Planner 5D and RoomSketcher, EUR for Coohom). They may have changed since. Check the linked pages for current terms.",
  },
  faqTitle: 'Questions',
  // The first four (EXEC 21 Dec 2026, drafts/hd-ai-page-fixes-2026-12-21.md §2) replace the old
  // "Which files work?". No prices. DXF is marked "(web and Android)" because the iOS file
  // picker's DXF support isn't verified. A third item is the visible HTML when the answer
  // has links; the JSON-LD always uses the plain text in the second item.
  faq: [
    ['Is HomeDesigner free?', "It's free to start. Importing a floor plan is free, as often as you like. Without Pro you keep one project at a time, so a new import can replace the old one; Pro lets you keep more projects."],
    [
      'Does it work on iPhone?',
      'Yes. HomeDesigner is on the App Store for iPhone and iPad, on Google Play for Android, and it runs in your browser. Plan import and the 3D walk-through work on all of them; the AI tools are on the web and Android for now.',
      `Yes. HomeDesigner is on the <a href="${APP_STORE}" target="_blank" rel="noopener">App Store</a> for iPhone and iPad, on <a href="${PLAY}" target="_blank" rel="noopener">Google Play</a> for Android, and it runs in your browser. Plan import and the 3D walk-through work on all of them; the AI tools are on the web and Android for now.`,
    ],
    ["Is this the same as Chief Architect's Home Designer?", "No. HomeDesigner (homedesignerapp.com) is a separate app and is not related to Chief Architect's Home Designer desktop software."],
    ['Which files can I upload?', 'A PDF, a scan or a photo of the plan (JPG or PNG), or a DXF file from CAD (web and Android). The walls are traced for you, and you set the scale from one length you know.'],
    ['Do I need an account?', 'No. Your design is saved on your device. Sign in with Google only if you want to sync across devices.'],
    ["What if the trace isn't perfect?", 'Traced walls are normal walls: select one to move, shorten or delete it, or draw the missing piece.'],
    ['Can I import more than one house?', 'Your first project is free and you can re-import into it. A second project needs Pro.'],
    ['Do I need an account for AI?', 'Yes, a free Google sign-in, because points are kept on your account. Import, drawing, 3D and PNG export work without one.'],
    ['My plan is a scaled PDF or JPG (for example 1 inch = 6 feet). Can I import it?', 'Yes. When you import, set the plan\'s real width in metres; a rough value is fine. After the walls are traced, use the Measure tool on one wall whose real length you know, tap "Set scale", type that length and tap "Scale drawing". The whole plan is rescaled to match. If your units are set to imperial, you type that length in feet.'],
  ],
};

function renderUploadFree() {
  const code = 'en';
  const { ui, colon } = LANGS[code];
  const page = UPLOAD_FREE;
  const paths = { en: page.path };
  // The picture pair and its words are the AI page's "From a floor plan to 3D" block: no new images.
  const pair = AI_TOPIC.compare;
  const cap = AI_TOPIC.en.compare;
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'HomeDesigner', item: ORIGIN + homePath(code) },
        { '@type': 'ListItem', position: 2, name: page.crumb, item: ORIGIN + page.path },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: code,
      mainEntity: page.faq.map(([q, a]) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ];
  const points = (items) => `<ul class="points">
          ${items.map(([b, t]) => `<li>${b ? `<b>${esc(b)}</b> ` : ''}${esc(t)}</li>`).join('\n          ')}
        </ul>`;
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: page.title, description: page.description, paths, jsonLd })}
<body>
${header(code, null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="${homePath(code)}">HomeDesigner</a> › ${esc(page.crumb)}</p>
        <h1>${esc(page.h1[0])}<br /><span class="accent">${esc(page.h1[1])}</span></h1>
        <p class="sub">${esc(page.intro)}</p>
        <div class="ctas">
          ${playBadge(code, false)}
          <a class="btn primary" href="${esc(page.cta[1])}">${esc(page.cta[0])}</a>
        </div>
        ${guideLinks('upload-floor-plan-free')}
        <div class="compare">
          <figure>${img(pair.before, cap.beforeAlt, false)}<figcaption><b>${esc(cap.beforeCap[0] + colon)}</b> ${esc(cap.beforeCap[1])}</figcaption></figure>
          <figure>${img(pair.after, cap.afterAlt, false)}<figcaption><b>${esc(cap.afterCap[0] + colon)}</b> ${esc(cap.afterCap[1])}</figcaption></figure>
        </div>
      </div>
    </section>

    <section class="block band">
      <div class="wrap">
        <h2 class="title">${esc(page.howTitle)}</h2>
        <ol class="steps">
          ${page.steps.map(([h, p]) => `<li class="step"><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n          ')}
        </ol>
        <div class="ctas start">
          <a class="btn primary" href="${esc(page.cta[1])}">${esc(page.cta[0])}</a>
        </div>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <h2 class="title">${esc(page.freeTitle)}</h2>
        ${points(page.free)}
      </div>
    </section>

    <section class="block band" id="ai">
      <div class="wrap">
        <h2 class="title">${esc(page.ai.title)}</h2>
        <p class="lead">${esc(page.ai.lead)}</p>
        ${points(page.ai.list)}
        <div class="ctas start">
          <a class="btn primary" href="${esc(page.ai.cta[1])}">${esc(page.ai.cta[0])}</a>
        </div>
      </div>
    </section>

    <section class="block" id="prices">
      <div class="wrap">
        <h2 class="title" id="prices-title">${esc(page.prices.title)} <small>${esc(page.prices.checked)}</small></h2>
        <div class="table-scroll" role="region" aria-labelledby="prices-title" tabindex="0">
          <table class="price-table">
            <thead>
              <tr>${page.prices.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${page.prices.rows.map(([app, url, upload, paid]) => `<tr${url ? '' : ' class="own"'}><th scope="row">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(app)}</a>` : esc(app)}</th><td>${esc(upload)}</td><td>${esc(paid)}</td></tr>`).join('\n              ')}
            </tbody>
          </table>
        </div>
        <p class="compare-note"><em>${esc(page.prices.note)}</em></p>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <h2 class="title">${esc(page.faqTitle)}</h2>
        <div class="faq">
          ${page.faq.map(([q, a, html]) => `<details><summary>${esc(q)}</summary><p>${html ?? esc(a)}</p></details>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(ui.more)}</span>
        <div class="more">
          ${topicsIn(code).map((t) => `<a href="${topicPath(t, code)}"><b>${esc(moreCard(t, code)[0])}</b><span>${esc(moreCard(t, code)[1])}</span></a>`).join('\n          ')}
        </div>
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths)}
</body>
</html>
`;
}

// /compare/ and /compare/<app>-alternative/ (9 Dec 2026): English only, data and
// rules in scripts/compare-data.mjs. Same layout parts as /upload-floor-plan-free/.
const compareCrumbs = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: ORIGIN + path })),
});
const compareFaq = (faq) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  inLanguage: 'en',
  mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});
const compareList = (items) => `<ul class="points">
          ${items.map((t) => `<li>${esc(t)}</li>`).join('\n          ')}
        </ul>`;
const compareCta = (campaign) => ['Open HomeDesigner free', `/app/?utm_source=seo&utm_campaign=${campaign}`];

function comparePage({ title, description, path, crumbs, h1, opener, lead, campaign, body, faq }) {
  const code = 'en';
  const paths = { en: path };
  const cta = compareCta(campaign);
  const pair = AI_TOPIC.compare;
  const cap = AI_TOPIC.en.compare;
  const { colon, ui } = LANGS[code];
  return `<!doctype html>
<html lang="${code}">
${head(code, { title, description, paths, jsonLd: [compareCrumbs(crumbs), compareFaq(faq)] })}
<body>
${header(code, null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs">${crumbs.slice(0, -1).map(([n, p]) => `<a href="${p}">${esc(n)}</a> › `).join('')}${esc(crumbs[crumbs.length - 1][0])}</p>
        <h1>${esc(h1[0])}<br /><span class="accent">${esc(h1[1])}</span></h1>${opener ? `
        <p class="sub pick">${esc(opener)}</p>` : ''}
        <p class="sub">${esc(lead)}</p>
        <div class="ctas">
          ${playBadge(code, false)}
          <a class="btn primary" href="${esc(cta[1])}">${esc(cta[0])}</a>
        </div>
        <div class="compare">
          <figure>${img(pair.before, cap.beforeAlt, false)}<figcaption><b>${esc(cap.beforeCap[0] + colon)}</b> ${esc(cap.beforeCap[1])}</figcaption></figure>
          <figure>${img(pair.after, cap.afterAlt, false)}<figcaption><b>${esc(cap.afterCap[0] + colon)}</b> ${esc(cap.afterCap[1])}</figcaption></figure>
        </div>
      </div>
    </section>
${body}
    <section class="block" style="padding-top:0">
      <div class="wrap">
        <h2 class="title">Questions</h2>
        <div class="faq">
          ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ')}
        </div>
        <div class="ctas start">
          <a class="btn primary" href="${esc(cta[1])}">${esc(cta[0])}</a>
        </div>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(ui.more)}</span>
        <div class="more">
          <a href="/upload-floor-plan-free/"><b>Upload a floor plan free</b><span>PDF, photo or DXF to 3D.</span></a>
          <a href="/floor-plan-export-free/"><b>Export a floor plan free</b><span>Save your plan as a PNG image.</span></a>
          ${RIVALS.filter((r) => rivalPath(r) !== path).map((r) => `<a href="${rivalPath(r)}"><b>HomeDesigner vs ${esc(r.name)}</b><span>${esc(r.name)} alternative</span></a>`).join('\n          ')}
        </div>
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths)}
</body>
</html>
`;
}

const compareNote = (names) =>
  `Facts about ${names} as shown on ${names.includes(',') ? 'each company’s' : 'its'} own pricing page on ${COMPARE_CHECKED}, in the currency the page showed. They may have changed since; check the linked pages for current terms. HomeDesigner prices are shown in the app and on the Pro page in your currency.`;

function renderRival(r) {
  const path = rivalPath(r);
  const table = `
    <section class="block band" id="table">
      <div class="wrap">
        <h2 class="title" id="table-title">HomeDesigner vs ${esc(r.name)} <small>(checked ${esc(COMPARE_CHECKED)})</small></h2>
        <div class="table-scroll" role="region" aria-labelledby="table-title" tabindex="0">
          <table class="price-table">
            <thead>
              <tr><th scope="col"></th><th scope="col">HomeDesigner</th><th scope="col"><a href="${esc(r.pricing)}" target="_blank" rel="noopener">${esc(r.name)}</a></th></tr>
            </thead>
            <tbody>
              ${ROWS.map(([k, label]) => `<tr><th scope="row">${esc(label)}</th><td>${esc(OURS[k])}</td><td>${esc(r.them[k])}</td></tr>`).join('\n              ')}
            </tbody>
          </table>
        </div>
        <p class="compare-note"><em>${esc(compareNote(r.name))}</em></p>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <h2 class="title">Where ${esc(r.name)} is stronger</h2>
        ${compareList(r.stronger)}
        <h2 class="title" style="margin-top:36px">Where HomeDesigner is different</h2>
        ${compareList(r.different)}
      </div>
    </section>
`;
  return comparePage({
    title: r.title + ' | HomeDesigner',
    description: r.description,
    path,
    crumbs: [['HomeDesigner', '/'], ['Compare', COMPARE_PATH], [`vs ${r.name}`, path]],
    h1: [`A free ${r.name} alternative`, `HomeDesigner vs ${r.name}`],
    opener: r.opener,
    lead: r.lead,
    campaign: `vs-${r.key}`,
    body: table,
    faq: [
      ...r.faq,
      ['Do I need an account?', 'No. Your design is saved on your device. Sign in with Google only to sync across devices or to use AI.'],
      ['Is HomeDesigner really free?', 'Drawing, plan import, furnishing your first project, the 3D walk-through and PNG export (with a small watermark) are free, with no ads. On the web, free 3D lasts 3 minutes. Pro adds more projects and floors, the full catalog, PDF/DXF/IFC export and watermark-free images.'],
    ],
  });
}

function renderCompareHub() {
  const short = (t) => firstSentence(t).replace(/\.$/, '');
  const table = `
    <section class="block band" id="table">
      <div class="wrap">
        <h2 class="title" id="table-title">Free plans side by side <small>(checked ${esc(COMPARE_CHECKED)})</small></h2>
        <p class="lead" style="margin-bottom:22px">Most home design apps are free to try and then charge for the parts you need: importing a plan, exporting it, or more credits. Here's what each one includes for free, checked on their own pricing pages.</p>
        <div class="table-scroll" role="region" aria-labelledby="table-title" tabindex="0">
          <table class="price-table">
            <thead>
              <tr><th scope="col">App</th><th scope="col">Free plan</th><th scope="col">Upload an existing plan</th><th scope="col">Paid plan</th></tr>
            </thead>
            <tbody>
              <tr class="own"><th scope="row">HomeDesigner</th><td>${esc(short(OURS.free))}</td><td>${esc(OURS.upload)}</td><td>${esc(short(OURS.paid))}</td></tr>
              ${RIVALS.map((r) => `<tr><th scope="row"><a href="${rivalPath(r)}">${esc(r.name)}</a></th><td>${esc(r.them.free)}</td><td>${esc(r.them.upload)}</td><td>${esc(r.them.paid)}</td></tr>`).join('\n              ')}
            </tbody>
          </table>
        </div>
        <p class="compare-note"><em>${esc(compareNote(RIVALS.map((r) => r.name).join(', ')))}</em></p>
      </div>
    </section>
`;
  return comparePage({
    title: 'Free Home Design App Alternatives Compared | HomeDesigner',
    description:
      'HomeDesigner compared with Planner 5D, RoomSketcher, Floorplanner, Homestyler and Maket: free plans, plan upload, export and prices side by side.',
    path: COMPARE_PATH,
    crumbs: [['HomeDesigner', '/'], ['Compare', COMPARE_PATH]],
    h1: ['How HomeDesigner compares', 'with other home design apps'],
    // The first line of body text says who we are, word for word (AI-search fix, Dec 2026).
    lead: 'HomeDesigner (homedesignerapp.com) is a floor plan and 3D home design app for the web, iPhone, iPad and Android: draw or import a floor plan, furnish it and walk through it in 3D, free to start.',
    campaign: 'compare',
    body: table,
    faq: [
      ['Which home design app is free?', 'Most have a free plan with limits. In HomeDesigner, drawing, plan import, your first project in 3D and PNG export (with a small watermark) are free, with no ads and no credits. On the web, free 3D lasts 3 minutes.'],
      ['Which app can import my existing floor plan for free?', 'HomeDesigner imports PDF, image and DXF plans for free and traces the walls. In the other apps compared here, plan upload is a paid feature or limited to one conversion.'],
    ],
  });
}

// /floor-plan-export-free/ (EXEC cycles 590/592, 5 Dec 2026): English only, built like
// /upload-floor-plan-free/ (its own layout, no TOPICS entry). Copy is final:
// drafts/hd-free-import-copy-2026-12-05.md §6. Wording rules: "free, with a small
// watermark", never the export called free on its own; no HomeDesigner price and no
// Floor Plan Creator price, only what its developer's replies on Google Play say.
// `sourceNote` holds {{FPC_SOURCE_NOTE}} until the dated developer quote is filled in:
// the generator warns while it is still there, and the page must not go live with it.
// The picture is the floor-plan page's hero (the plan in the editor): no new images.
const FPC_SOURCE_PLACEHOLDER = '{{FPC_SOURCE_NOTE}}';
const EXPORT_FREE = {
  path: '/floor-plan-export-free/',
  updated: '2026-12-05',
  crumb: 'Export a floor plan',
  title: 'Export a floor plan as an image, free | HomeDesigner',
  description:
    'Draw or import a floor plan and save it as a PNG image for free, with a watermark. No ads, no account needed, in your browser and on iPhone, iPad and Android.',
  h1: ['Export your floor plan', 'as an image, free'],
  intro:
    'Drew a floor plan and want to send it to a builder, a partner or yourself? In HomeDesigner, saving your plan as a PNG image is free. Free images carry a "Made with HomeDesigner" label along the bottom corner. There are no ads, and you don\'t need an account to start.',
  cta: ['Make a plan', '/app/?utm_source=seo&utm_campaign=export-free'],
  howTitle: 'How it works',
  steps: [
    ['Draw or import your plan', 'Draw walls yourself, or import a PDF, photo or DXF and let the walls be traced for you.'],
    ['Add rooms, doors and furniture', 'Lengths and room areas show as you go.'],
    ['Export', 'Choose image export and save the PNG (download on the web, share on Android).'],
  ],
  freeTitle: "What's free and what's Pro",
  free: [
    ['Free:', 'PNG image export of your plan, with a corner watermark. Drawing, plan import and the 3D walk-through in your first project.'],
    ['Pro:', 'watermark-free images, a PDF plan pack (one scaled page per floor plus a room-area schedule), DXF for CAD and IFC for BIM, more projects and floors. Pro is a one-time purchase on the web; monthly, yearly or one-time on Android.'],
  ],
  elsewhere: {
    title: 'How export works elsewhere',
    checked: '(checked 5 Dec 2026)',
    cols: ['App', 'Plan export'],
    rows: [
      ['HomeDesigner', null, 'PNG image free (with watermark). PDF, DXF and IFC with Pro.'],
      ['Floor Plan Creator', 'https://play.google.com/store/apps/details?id=pl.planmieszkania.android', "Exporting plans needs a one-time purchase, according to the developer's own replies to reviews on Google Play."],
    ],
    sourceNote: 'Developer reply of 4 December 2026 to a review: "You need to buy the app to export floor plans."',
    note: 'Read on the Google Play listing on 5 December 2026. Terms may have changed since; check the listing for current details.',
  },
  faqTitle: 'Questions',
  faq: [
    ['Is the image really free?', 'Yes. Free images have a "Made with HomeDesigner · homedesignerapp.com" label in the bottom corner. Pro removes it.'],
    ['Can I export a PDF or a CAD file?', 'PDF, DXF and IFC are part of Pro.'],
    ['Are there ads?', 'No.'],
    ['Do I need an account?', 'No. Your plan is saved on your device; sign in with Google only to sync across devices.'],
  ],
};

function renderExportFree() {
  const code = 'en';
  const { ui } = LANGS[code];
  const page = EXPORT_FREE;
  const paths = { en: page.path };
  const plansTopic = TOPICS.find((t) => t.en.slug === 'floor-plan-maker');
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'HomeDesigner', item: ORIGIN + homePath(code) },
        { '@type': 'ListItem', position: 2, name: page.crumb, item: ORIGIN + page.path },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: code,
      mainEntity: page.faq.map(([q, a]) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ];
  const t = page.elsewhere;
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: page.title, description: page.description, paths, jsonLd })}
<body>
${header(code, null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="${homePath(code)}">HomeDesigner</a> › ${esc(page.crumb)}</p>
        <h1>${esc(page.h1[0])}<br /><span class="accent">${esc(page.h1[1])}</span></h1>
        <p class="sub">${esc(page.intro)}</p>
        <div class="ctas">
          ${playBadge(code, false)}
          <a class="btn primary" href="${esc(page.cta[1])}">${esc(page.cta[0])}</a>
        </div>
        <div class="hero-shot">${img(plansTopic.hero, plansTopic.en.heroAlt, false)}</div>
      </div>
    </section>

    <section class="block band">
      <div class="wrap">
        <h2 class="title">${esc(page.howTitle)}</h2>
        <ol class="steps">
          ${page.steps.map(([h, p]) => `<li class="step"><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n          ')}
        </ol>
        <div class="ctas start">
          <a class="btn primary" href="${esc(page.cta[1])}">${esc(page.cta[0])}</a>
        </div>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <h2 class="title">${esc(page.freeTitle)}</h2>
        <ul class="points">
          ${page.free.map(([b, text]) => `<li><b>${esc(b)}</b> ${esc(text)}</li>`).join('\n          ')}
        </ul>
      </div>
    </section>

    <section class="block band" id="elsewhere">
      <div class="wrap">
        <h2 class="title" id="elsewhere-title">${esc(t.title)} <small>${esc(t.checked)}</small></h2>
        <div class="table-scroll" role="region" aria-labelledby="elsewhere-title" tabindex="0">
          <table class="price-table two">
            <thead>
              <tr>${t.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${t.rows.map(([app, url, text]) => `<tr${url ? '' : ' class="own"'}><th scope="row">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(app)}</a>` : esc(app)}</th><td>${esc(text)}</td></tr>`).join('\n              ')}
            </tbody>
          </table>
        </div>
        <p class="compare-note"><em>${esc(t.sourceNote)} ${esc(t.note)}</em></p>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <h2 class="title">${esc(page.faqTitle)}</h2>
        <div class="faq">
          ${page.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(ui.more)}</span>
        <div class="more">
          ${topicsIn(code).map((topic) => `<a href="${topicPath(topic, code)}"><b>${esc(moreCard(topic, code)[0])}</b><span>${esc(moreCard(topic, code)[1])}</span></a>`).join('\n          ')}
        </div>
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths)}
</body>
</html>
`;
}

// The /floor-plans/ pages (TASKS T10b): English only, data in scripts/floor-plans-data.mjs.
const fpText = (s) => (FLOOR_PLANS_DRAFT && s.trim() === 'TODO' ? DRAFT_PLACEHOLDER : s);
const fpDraft = (html) => (FLOOR_PLANS_DRAFT ? html.replace('<head>', '<head>\n  <meta name="robots" content="noindex" />') : html);
const fpPath = (plan) => `${FLOOR_PLANS_PATH}${plan.slug}/`;
const fpImg = (i, alt, lazy = true) =>
  `<img src="${i.src}" alt="${esc(alt)}" width="${i.w}" height="${i.h}"${lazy ? ' loading="lazy"' : ''} />`;
const fpArea = (p) => `${p.areaM2} m² (${p.areaSqFt.toLocaleString('en-US')} sq ft)`;
const fpFacts = (p) => [
  p.beds ? `${p.beds} bedroom${p.beds > 1 ? 's' : ''}` : 'Sleeping area in the living space',
  `${p.baths} bath${p.baths === 1 ? '' : 's'}`,
  `${p.storeys} storey${p.storeys > 1 ? 's' : ''}`,
  `${p.footprint.m} (${p.footprint.ft})`,
  `${fpArea(p)}${p.storeys > 1 ? ' in total' : ''}`,
];
const fpCrumbs = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: ORIGIN + path })),
});
const fpCards = (plans) => `<div class="more">
          ${plans.map((p) => `<a href="${fpPath(p)}"><b>${esc(p.h1)}</b><span>${esc(`${fpFacts(p).slice(0, 2).join(', ')}, ${fpArea(p)}`)}</span></a>`).join('\n          ')}
        </div>`;
const fpParas = (text, cls) => text.split(/\n\s*\n/).map((para) => `        <p class="${cls}">${esc(para.trim())}</p>`).join('\n');

function renderFloorPlan(plan) {
  const { ui } = LANGS.en;
  const path = fpPath(plan);
  const paths = { en: path };
  const jsonLd = [
    fpCrumbs([['HomeDesigner', '/'], ['Floor plans', FLOOR_PLANS_PATH], [plan.h1, path]]),
    {
      '@context': 'https://schema.org',
      '@type': 'CreativeWork',
      name: plan.h1,
      description: plan.description,
      url: ORIGIN + path,
      image: Object.values(plan.images).map((i) => ORIGIN + i.src),
      inLanguage: 'en',
      isAccessibleForFree: true,
      creator: { '@type': 'Organization', name: 'HomeDesigner', url: `${ORIGIN}/` },
    },
  ];
  return `<!doctype html>
<html lang="en">
${head('en', { title: plan.title, description: plan.description, paths, jsonLd })}
<body>
${header('en', null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="/">HomeDesigner</a> › <a href="${FLOOR_PLANS_PATH}">Floor plans</a> › ${esc(plan.h1)}</p>
        <h1>${esc(plan.h1)}</h1>
        <p class="sub">${fpFacts(plan).map(esc).join(' · ')}</p>
        <div class="ctas">
          <a class="btn primary" style="white-space:normal;text-align:center" href="${plan.appLink}">Open this plan in HomeDesigner (free to start)</a>
          ${playBadge('en', false)}
        </div>
        <p class="sub">Free to start, in your browser and on iPhone, iPad and Android.</p>
        <div class="hero-shot">${fpImg(plan.images.view3d, `${plan.h1}, furnished, in 3D`, false)}</div>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <span class="kicker">The plan</span>
        <h2 class="title">Rooms and sizes</h2>
${fpParas(fpText(plan.body), 'lead')}
        <div class="split">
          <div class="pic">${plan.images.plan2
            ? `<figure style="margin:0 0 16px">${fpImg(plan.images.plan, `${plan.h1}: 2D floor plan, ground floor`)}<figcaption>Ground floor</figcaption></figure>
            <figure style="margin:0 0 16px">${fpImg(plan.images.plan2, `${plan.h1}: 2D floor plan, upper floor`)}<figcaption>Upper floor</figcaption></figure>
            <figure style="margin:0">${fpImg(plan.images.view3dUpper, `${plan.h1}: upper floor, furnished, in 3D`)}<figcaption>Upper floor in 3D</figcaption></figure>`
            : fpImg(plan.images.plan, `${plan.h1}: 2D floor plan`)}</div>
          <div>
${plan.floors.map((floor) => `            <h3>${esc(floor.name)}</h3>
            <table class="plan-rooms">
              <thead><tr><th>Room</th><th>Metres</th><th>Feet</th><th>Area</th></tr></thead>
              <tbody>
                ${floor.rooms.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.m)}</td><td>${esc(r.ft)}</td><td>${r.areaM2} m²</td></tr>`).join('\n                ')}
              </tbody>
            </table>`).join('\n')}
          </div>
        </div>
        <p class="lead">${esc(plan.invite)}</p>
        <div class="ctas">
          <a class="btn primary" style="white-space:normal;text-align:center" href="${plan.appLink}">Open this plan in HomeDesigner (free to start)</a>
        </div>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(ui.more)}</span>
        ${fpCards(FLOOR_PLANS.filter((p) => p !== plan))}
      </div>
    </section>

${getTheApp('en')}
  </main>

${footer('en', paths)}
</body>
</html>
`;
}

function renderFloorPlansHub() {
  const hub = FLOOR_PLANS_HUB;
  const paths = { en: FLOOR_PLANS_PATH };
  const jsonLd = [
    fpCrumbs([['HomeDesigner', '/'], ['Floor plans', FLOOR_PLANS_PATH]]),
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: FLOOR_PLANS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: ORIGIN + fpPath(p), name: p.h1 })),
    },
  ];
  return `<!doctype html>
<html lang="en">
${head('en', { title: hub.title, description: hub.description, paths, jsonLd })}
<body>
${header('en', null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="/">HomeDesigner</a> › Floor plans</p>
        <h1>${esc(hub.h1)}</h1>
${fpParas(fpText(hub.intro), 'sub')}
      </div>
    </section>

    <section class="block">
      <div class="wrap">
${FLOOR_PLANS.map((p) => `        <div class="split">
          <div class="pic"><a href="${fpPath(p)}">${fpImg(p.images.view3d, `${p.h1} in 3D`)}</a></div>
          <div>
            <h3><a href="${fpPath(p)}">${esc(p.h1)}</a></h3>
            <p>${fpFacts(p).map(esc).join(' · ')}</p>
            <div class="ctas"><a class="btn" href="${fpPath(p)}">See the plan</a> <a class="btn primary" href="${p.appLink}">Open in HomeDesigner</a></div>
          </div>
        </div>`).join('\n')}
      </div>
    </section>

${getTheApp('en')}
  </main>

${footer('en', paths)}
</body>
</html>
`;
}

// The kitchen-layout pages (SEO S2): a hub and five layouts in en/fr/de, data in
// scripts/kitchen-layouts-data.mjs. Draft (KITCHEN_LAYOUTS_DRAFT=1): pictures may
// be missing, the pages carry noindex and stay out of the sitemap.

/** French texts get the same non-breaking spaces as the topic pages. */
const klText = (code, v) => (code === 'fr' ? frenchSpacing(v) : v);
const klDraft = (html) => (KITCHEN_LAYOUTS_DRAFT ? html.replace('<head>', '<head>\n  <meta name="robots" content="noindex" />') : html);
const klPaths = (pick) => Object.fromEntries(KITCHEN_CODES.map((c) => [c, pick(c).path]));
const KITCHEN_TOPIC = TOPICS.find((t) => t.en.slug === 'kitchen-planner');
function furnishedLinks(code) {
  const names = code === 'de' ? ['Kleine Küche', 'L-Küche'] : ['Petite cuisine', 'Cuisine en L'];
  return `<div class="guide-links">${['small-kitchen', 'l-shaped-kitchen'].map((slug, i) => {
    const size = KITCHEN_LAYOUTS.find(l => l.slug === slug)[code].buttons[0].label;
    return `<a href="/app/?utm_source=seo&amp;utm_campaign=${slug}-${code}#kitchen=${slug}">${names[i]} · ${size} · 3D →</a>`;
  }).join('')}</div>`;
}
const klPlannerLink = (code) => `<p><a href="${topicPath(KITCHEN_TOPIC, code)}">${esc(KITCHEN_TOPIC[code].nav)}</a></p>`;
const klCards = (code, layouts) => `<div class="more">
          ${layouts.map((l) => { const p = klText(code, l[code]); return `<a href="${p.path}"><b>${esc(p.title)}</b><span>${esc(p.example)}</span></a>`; }).join('\n          ')}
        </div>`;

function renderKitchenLayout(layout, code) {
  const ui = klText(code, KITCHEN_UI[code]);
  const alt = klText(code, KITCHEN_ALT[code]);
  const page = klText(code, layout[code]);
  const hub = klText(code, KITCHEN_HUB[code]);
  const paths = klPaths((c) => layout[c]);
  const jsonLd = [
    fpCrumbs([['HomeDesigner', homePath(code)], [ui.back, hub.path], [page.title, page.path]]),
  ];
  const label = (b) => (page.buttons.length > 1 ? `${ui.button} (${b.label})` : ui.button);
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: page.title, description: page.description, paths, jsonLd })}
<body>
${header(code, null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="${homePath(code)}">HomeDesigner</a> › <a href="${hub.path}">${esc(ui.back)}</a> › ${esc(page.title)}</p>
        <h1>${esc(page.title)}</h1>
        <p class="sub">${esc(page.example)}</p>
        <p class="lead" style="margin-left:auto;margin-right:auto">${esc(page.body)}</p>
        <div class="ctas">
          <a class="btn primary" style="white-space:normal" href="/app/?utm_source=seo&amp;utm_campaign=${layout.slug}-${code}#kitchen=${layout.slug}">${esc(ui.furnished)} · ${esc(page.buttons[0].label)}</a>
          ${page.buttons.map((b) => `<a class="btn" style="white-space:normal;text-align:center" href="${b.href}">${esc(label(b))}</a>`).join('\n          ')}
        </div>
        <p class="sub">${esc(ui.under)}</p>
${page.proNote ? `        <p class="sub">${esc(ui.proNote)}</p>\n` : ''}      </div>
    </section>

    <section class="block">
      <div class="wrap">
        <div class="compare">
          <figure>${fpImg(layout.images.view3d, `${page.title}: ${alt.view3d}`)}<figcaption>${esc(ui.caption)}</figcaption></figure>
          <figure>${fpImg(layout.images.plan, `${page.title}: ${alt.plan}`)}<figcaption>${esc(ui.caption)}</figcaption></figure>
        </div>
      </div>
    </section>

    <section class="block" style="padding-top:0">
      <div class="wrap">
        <span class="kicker">${esc(LANGS[code].ui.more)}</span>
        ${klCards(code, KITCHEN_LAYOUTS.filter((l) => l !== layout))}
        <p style="margin-top:18px"><a href="${hub.path}">${esc(ui.back)}</a></p>
        ${klPlannerLink(code)}
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths)}
</body>
</html>
`;
}

function renderKitchenHub(code) {
  const hub = klText(code, KITCHEN_HUB[code]);
  const ui = klText(code, KITCHEN_UI[code]);
  const alt = klText(code, KITCHEN_ALT[code]);
  const paths = klPaths((c) => KITCHEN_HUB[c]);
  const jsonLd = [
    fpCrumbs([['HomeDesigner', homePath(code)], [ui.back, hub.path]]),
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: KITCHEN_LAYOUTS.map((l, i) => ({ '@type': 'ListItem', position: i + 1, url: ORIGIN + l[code].path, name: klText(code, l[code]).title })),
    },
  ];
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: hub.title, description: hub.description, paths, jsonLd })}
<body>
${header(code, null)}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs"><a href="${homePath(code)}">HomeDesigner</a> › ${esc(ui.back)}</p>
        <h1>${esc(hub.title)}</h1>
        <p class="sub">${esc(hub.body)}</p>
      </div>
    </section>

    <section class="block">
      <div class="wrap">
${KITCHEN_LAYOUTS.map((l) => { const p = klText(code, l[code]); return `        <div class="split">
          <div class="pic"><a href="${p.path}">${fpImg(l.images.view3d, `${p.title}: ${alt.view3d}`)}</a></div>
          <div>
            <h3><a href="${p.path}">${esc(p.title)}</a></h3>
            <p>${esc(p.example)}</p>
          </div>
        </div>`; }).join('\n')}
        ${klPlannerLink(code)}
      </div>
    </section>

${getTheApp(code)}
  </main>

${footer(code, paths)}
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Single landing pages for a phrase one country types (keywords.md §7, Dec 2026):
// India searches "house map design" and "ghar ka naksha", Brazil "planta baixa".
// One layout: intro, two pictures, three steps, what is free, links. `code` is
// 'en' (the English header and footer) or a LANDING_LOCALES key, which gets a
// header and footer in its own language with no links to pages that language
// does not have. Each page is its own canonical and claims no translations.
// Free means free to use with optional Pro; no prices here.
const LANDING_PICTURES = [
  { src: 'plan-2d.webp', w: 1280, h: 823 },
  { src: 'house-3d.webp', w: 1101, h: 782 },
];
const LANDINGS = [
  {
    code: 'en',
    path: '/house-map-design/',
    campaign: 'house-map-design',
    crumb: 'House map design',
    title: 'House Map Design Free: Draw Your Ghar Ka Naksha in 3D | HomeDesigner',
    description:
      'Make a house map design for your plot: draw your ghar ka naksha with exact sizes in feet or metres, add furniture and walk through the house in 3D.',
    h1: ['House map design', 'for your ghar ka naksha, in 3D'],
    intro: 'Make a house map design for your plot, your ghar ka naksha: draw the floor plan with exact sizes in feet or metres, then walk through the house in 3D.',
    cta: 'Draw your house map →',
    pictures: [
      ['A house map drawn to scale with room names, areas and wall sizes in the HomeDesigner editor', 'The house map', 'Every room with its size and area.'],
      ['The same house in 3D with furniture, seen from above', 'The same house in 3D', 'Furnished, ready to walk through.'],
    ],
    howTitle: 'Make your house map in three steps',
    steps: [
      ['Draw or import the plan', 'Draw each wall and type its exact length in feet or metres. If you already have a naksha as a PDF, a photo, or a DXF or DWG file, import it and the walls are traced for you to check.'],
      ['Add doors, windows and furniture', 'Place doors and windows on the walls, then furnish each room: beds, sofas, the kitchen, the bathroom. Move things around until every room works.'],
      ['Walk through the house in 3D', 'Switch from the 2D map to 3D and walk from room to room, so you can see the house before anything is built.'],
    ],
    freeTitle: 'Free to use, with optional Pro',
    free: [
      'HomeDesigner is free to use on Android and in your browser, with an optional Pro upgrade. You can save your house map as a PNG image with a HomeDesigner watermark for free. PDF, DXF and IFC export come with Pro.',
    ],
    links: [
      ['/floor-plan-maker/', 'Free floor plan maker'],
      ['/upload-floor-plan-free/', 'Upload a floor plan free'],
    ],
  },
  {
    code: 'pt-BR',
    path: '/pt/planta-baixa/',
    campaign: 'planta-baixa',
    crumb: 'Planta baixa',
    title: 'Planta baixa de casa grátis: faça sua planta em 3D | HomeDesigner',
    description:
      'Faça a planta baixa da sua casa com medidas exatas em metros ou pés, coloque portas, janelas e móveis e passeie pela casa em 3D. No Android e no navegador.',
    h1: ['Planta baixa de casa', 'do desenho ao 3D'],
    intro: 'O HomeDesigner é um aplicativo grátis para fazer planta baixa de casa e projetar sua casa em 3D, com planejador de ambientes, tudo em um.',
    cta: 'Fazer minha planta baixa →',
    pictures: [
      ['Planta baixa de uma casa em escala, com nomes dos ambientes, áreas e medidas das paredes no editor do HomeDesigner', 'A planta baixa', 'Cada ambiente com suas medidas e sua área.'],
      ['A mesma casa em 3D com móveis, vista de cima', 'A mesma casa em 3D', 'Mobiliada, pronta para você passear por ela.'],
    ],
    howTitle: 'Sua planta baixa em três passos',
    steps: [
      ['Desenhe ou importe a planta', 'Desenhe cada parede e digite o comprimento exato em metros ou pés. Se você já tem a planta em PDF, foto, DXF ou DWG, importe o arquivo e as paredes são traçadas para você conferir.'],
      ['Coloque portas, janelas e móveis', 'Posicione portas e janelas nas paredes e mobilie cada ambiente: camas, sofás, a cozinha, o banheiro. Mude tudo de lugar até cada ambiente funcionar.'],
      ['Passeie pela casa em 3D', 'Passe da planta 2D para o 3D e caminhe de um ambiente a outro, para ver a casa antes de a obra começar.'],
    ],
    freeTitle: 'Grátis para usar, com Pro opcional',
    free: [
      'O HomeDesigner é grátis para usar no Android e no navegador, com um plano Pro opcional. Você pode salvar sua planta baixa como imagem PNG com a marca d’água do HomeDesigner sem pagar. A exportação em PDF, DXF e IFC faz parte do Pro.',
    ],
    links: [],
  },
];

function renderLanding(page) {
  const { code } = page;
  const { ui, name } = locale(code);
  const english = code === 'en';
  const paths = { [code]: page.path };
  const home = english ? homePath(code) : page.path;
  const appLink = esc(`/app/?utm_source=seo&utm_campaign=${page.campaign}`);
  const jsonLd = [fpCrumbs(english ? [['HomeDesigner', home], [page.crumb, page.path]] : [[page.crumb, page.path]])];
  const ownHeader = () => `  <header>
    <div class="wrap nav">
      ${siteMenu(code, [page.crumb, page.path])}
      <a class="logo" href="${home}"><img src="/assets/brand-icon.png" alt="" width="32" height="32" />HomeDesigner</a>
      <nav class="links">
        <a href="${page.path}" aria-current="page">${esc(page.crumb)}</a>
        <a href="#how">${esc(ui.how)}</a>
      </nav>
      <span class="spacer"></span>
      <a class="btn" href="${playUrl(code)}" target="_blank" rel="noopener">${esc(ui.playShort)}</a>
      <a class="btn primary" href="${appLink}">${esc(ui.openApp)}</a>
    </div>
  </header>`;
  const ownFooter = () => `  <footer>
    <div class="wrap row">
      <span>© ${COPYRIGHT_YEAR} HomeDesigner</span>
      <span class="spacer"></span>
      <a href="${page.path}">${esc(page.crumb)}</a>
      <a href="/privacy">${esc(ui.privacy)}</a>
      <a href="/terms/">${esc(ui.terms)}</a>
    </div>
    <nav class="wrap langs" aria-label="${esc(ui.language)}">
      <a href="${page.path}" hreflang="${code}" lang="${code}" aria-current="page">${esc(name)}</a>
    </nav>
  </footer>`;
  return `<!doctype html>
<html lang="${code}">
${head(code, { title: page.title, description: page.description, paths, jsonLd })}
<body>
${english ? header(code, null) : ownHeader()}

  <main>
    <section class="hero">
      <div class="wrap">
        <p class="crumbs">${english ? `<a href="${home}">HomeDesigner</a> › ${esc(page.crumb)}` : `HomeDesigner › ${esc(page.crumb)}`}</p>
        <h1>${esc(page.h1[0])}<br /><span class="accent">${esc(page.h1[1])}</span></h1>
        <p class="sub">${esc(page.intro)}</p>
        <div class="ctas">
          ${playBadge(code, false)}
          <a class="btn primary" href="${appLink}">${esc(page.cta)}</a>
        </div>
        <div class="compare">
          ${page.pictures.map(([alt, b, text], i) => `<figure>${img(LANDING_PICTURES[i], alt, false)}<figcaption><b>${esc(b)}.</b> ${esc(text)}</figcaption></figure>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section class="block band guide" id="how">
      <div class="wrap">
        <h2 class="title">${esc(page.howTitle)}</h2>
        <ol class="steps">
          ${page.steps.map(([h, p]) => `<li class="step"><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n          ')}
        </ol>
        <div class="ctas"><a class="btn primary" href="${appLink}">${esc(page.cta)}</a></div>
      </div>
    </section>

    <section class="block guide">
      <div class="wrap">
        <h2 class="title">${esc(page.freeTitle)}</h2>
        ${page.free.map((p) => `<p class="lead">${esc(p)}</p>`).join('\n        ')}${page.links.length ? `
        <div class="guide-links">${page.links.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join('')}</div>` : ''}
      </div>
    </section>

${getTheApp(code)}
  </main>

${english ? footer(code, paths) : ownFooter()}
</body>
</html>
`;
}

// Search results cut a title at about 65 characters and a description at about
// 160, and a description under 120 wastes the space. Refuse to write a page
// that would be cut, so a new translation cannot ship one by accident.
const problems = [];
const checkMeta = (where, { title, description }) => {
  if (title.length >= 65) problems.push(`${where}: title is ${title.length} characters (limit 64)`);
  if (description.length < 120 || description.length > 160) problems.push(`${where}: description is ${description.length} characters (120 to 160)`);
};
for (const code of CODES) {
  if (LANGS[code].home) checkMeta(homePath(code), LANGS[code].home);
  for (const topic of topicsIn(code)) {
    const page = topic[code];
    checkMeta(topicPath(topic, code), page);
    if (page.rows.length !== topic.shots.length) problems.push(`${topicPath(topic, code)}: ${page.rows.length} rows for ${topic.shots.length} pictures`);
  }
}
for (const guide of guides) checkMeta(guide.slug, guide);
// The landing pages' titles are given word for word by the keyword research and
// run past 64 only in the " | HomeDesigner" tail, so the limit is applied to the
// part before it. Descriptions follow the same rule as everywhere else.
for (const page of LANDINGS) {
  checkMeta(page.path, { title: page.title.replace(/ \| HomeDesigner$/, ''), description: page.description });
  if (!locale(page.code)) problems.push(`${page.path}: no language "${page.code}"`);
}
// The /floor-plans/ pages: nothing is written while one is thin, has no
// pictures or says something it cannot back up (floor-plans-data.mjs).
problems.push(...floorPlanProblems((src) => existsSync(resolve(site, `.${src}`))));
// The kitchen-layout pages: the same rules (kitchen-layouts-data.mjs).
problems.push(...kitchenLayoutProblems((src) => existsSync(resolve(site, `.${src}`))));
if (kitchenLayoutWarnings.length) console.warn(['DRAFT ONLY, a normal build refuses:', ...kitchenLayoutWarnings].join('\n'));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const write = async (path, html) => {
  const dir = resolve(site, `.${path}`);
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, 'index.html'), html);
};

function renderGuide(page) {
  const paths = { en: `/${page.slug}/` };
  const parent = page.slug === 'dwg-to-3d' ? ['Upload a plan', UPLOAD_FREE.path] : ['Room planner', '/room-planner/'];
  const jsonLd = [fpCrumbs([['HomeDesigner', '/'], parent, [page.name, paths.en]])];
  return `<!doctype html>
<html lang="en">
${head('en', { title: page.title, description: page.description, paths, jsonLd })}
<body>
${header('en', null)}
  <main>
    ${guideContent(page)}
${getTheApp('en')}
  </main>
${footer('en', paths)}
</body>
</html>
`;
}

// Keep the measurement rules identical on the site and in the editor.
await build({
  entryPoints: [resolve(root, 'src/lib/starterRoom.ts')],
  outfile: resolve(site, 'assets/room-layout.js'), format: 'esm', target: 'es2020',
});
const written = [];
for (const guide of guides) {
  const path = `/${guide.slug}/`;
  await write(path, renderGuide(guide));
  written.push(path);
}
for (const page of LANDINGS) {
  await write(page.path, renderLanding(page));
  written.push(page.path);
}
for (const code of CODES) {
  if (LANGS[code].home) {
    await write(homePath(code), renderHome(code));
    written.push(homePath(code));
  }
  for (const topic of topicsIn(code)) {
    await write(topicPath(topic, code), renderTopic(topic, code));
    written.push(topicPath(topic, code));
  }
}
await write(topicPath(HOUSE_DESIGN, 'en'), renderTopic(HOUSE_DESIGN, 'en'));
written.push(topicPath(HOUSE_DESIGN, 'en'));
if (SOLO_FOOTER_LINKS.map(([path]) => path).join() !== [UPLOAD_FREE.path, EXPORT_FREE.path].join()) throw new Error('SOLO_FOOTER_LINKS no longer matches UPLOAD_FREE / EXPORT_FREE');
for (const [, links] of MENU_EN) for (const [label, href] of links) if (!existsSync(resolve(root, 'site', `.${href}index.html`))) throw new Error(`MENU_EN: no page at ${href} (${label})`);
await write(UPLOAD_FREE.path, renderUploadFree());
await write(EXPORT_FREE.path, renderExportFree());
await write(COMPARE_PATH, renderCompareHub());
for (const r of RIVALS) await write(rivalPath(r), renderRival(r));
if (EXPORT_FREE.elsewhere.sourceNote.includes(FPC_SOURCE_PLACEHOLDER)) console.log(`NOT READY: ${EXPORT_FREE.path} still shows ${FPC_SOURCE_PLACEHOLDER} under its table. Fill in EXPORT_FREE.elsewhere.sourceNote before deploying.`);
await write(FLOOR_PLANS_PATH, fpDraft(renderFloorPlansHub()));
if (!FLOOR_PLANS_DRAFT) written.push(FLOOR_PLANS_PATH);
for (const plan of FLOOR_PLANS) {
  await write(`${FLOOR_PLANS_PATH}${plan.slug}/`, fpDraft(renderFloorPlan(plan)));
  if (!FLOOR_PLANS_DRAFT) written.push(`${FLOOR_PLANS_PATH}${plan.slug}/`);
}
if (FLOOR_PLANS_DRAFT) console.log('DRAFT floor-plan pages: placeholder text, noindex, left out of the sitemap. Do not deploy.');
const kitchenWritten = [];
for (const code of KITCHEN_CODES) {
  await write(KITCHEN_HUB[code].path, klDraft(renderKitchenHub(code)));
  kitchenWritten.push(KITCHEN_HUB[code].path);
  for (const layout of KITCHEN_LAYOUTS) {
    await write(layout[code].path, klDraft(renderKitchenLayout(layout, code)));
    kitchenWritten.push(layout[code].path);
  }
}
if (KITCHEN_LAYOUTS_DRAFT) console.log(`DRAFT kitchen-layout pages (${kitchenWritten.length}): pictures may be missing, noindex, left out of the sitemap. Do not deploy.`);

// Every Google Play link on the site carries an install referrer naming the page
// it was on (TASKS T1, 27 Nov 2026). The app reads it once through the Play
// Install Referrer API and reports `source` = "website:<page>" (src/lib/events.ts
// sourceFromReferrer: utm_source + ":" + utm_campaign), so site-driven installs
// stop counting as organic. Only href attributes are tagged, never JSON-LD, and
// a link that already has a referrer is left alone, so this pass can run on the
// hand-written pages (/, /buy/, ...) as well as the generated ones and be re-run.
const PLAY_HREF = /href="(https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.homedesigner\.app(?:&amp;hl=[A-Za-z-]+)?)"/g;
export const pageCampaign = (path) => path.replace(/^\/+|\/+$/g, '').replace(/\//g, '-').replace(/\.html$/, '') || 'home';
export const playReferrer = (campaign) =>
  encodeURIComponent(`utm_source=website&utm_medium=${campaign}&utm_campaign=${campaign}`);
export const tagPlayLinks = (html, path) =>
  html.replace(PLAY_HREF, (_, url) => `href="${url}&amp;referrer=${playReferrer(pageCampaign(path))}"`);

{
  const { readdir, readFile } = await import('node:fs/promises');
  const pages = async (dir, rel) => {
    const out = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === 'app') continue;
        out.push(...await pages(resolve(dir, entry.name), `${rel}${entry.name}/`));
      } else if (entry.name === 'index.html') out.push([resolve(dir, entry.name), rel]);
    }
    return out;
  };
  let tagged = 0;
  for (const [file, rel] of await pages(site, '/')) {
    const html = await readFile(file, 'utf8');
    const next = tagPlayLinks(html, rel);
    if (next !== html) { await writeFile(file, next); tagged++; }
  }
  console.log(`Play links tagged with an install referrer in ${tagged} page(s).`);
}

// Only pages that should appear in search results. /app/ is listed because
// people search for an online floor planner and that is the page that is one.
// No reliable per-page modification history is available at build time.
// Omit optional lastmod values instead of dating whole groups of pages together.
const entries = [
  ['/', '1.0'],
  ...written.map((path) => [path, '0.9']),
  [UPLOAD_FREE.path, '0.9'],
  [EXPORT_FREE.path, '0.9'],
  [COMPARE_PATH, '0.8'],
  ...RIVALS.map((r) => [rivalPath(r), '0.8']),
  ...(KITCHEN_LAYOUTS_DRAFT ? [] : kitchenWritten.map((path) => [path, '0.9'])),
  ['/app/', '0.8'],
  ['/buy/', '0.6'],
  ['/community/', '0.5'],
  ['/terms/', '0.2'],
  // /delete-account/ is for Google Play, not search.
];
await writeFile(
  resolve(site, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(([path, pri]) => `  <url><loc>${ORIGIN}${path}</loc><priority>${pri}</priority></url>`).join('\n')}
</urlset>
`,
);

console.log(
  `Wrote ${written.length + 3 + RIVALS.length + kitchenWritten.length} pages including ${guides.length} guides and sitemap.xml (${entries.length} URLs) into site/`,
);
