#!/bin/sh
# Copies the outside libraries the pages use into src/vendor, so the portal loads nothing from other websites.
# Run after "npm install" when a library version changes: sh tools/vendor.sh
set -e
cd "$(dirname "$0")/.."
npm i --no-save --silent bootstrap@5.3.3 sortablejs@1.15.2 @fontsource/inter @fontsource/newsreader rrule@2.8.1 fullcalendar@6.1.15 @fullcalendar/rrule@6.1.15 html2canvas@1.4.1 jspdf@2.5.1
V=src/vendor; mkdir -p $V/fonts
cp node_modules/bootstrap/dist/css/bootstrap.min.css $V/bootstrap.min.css
cp node_modules/bootstrap/dist/js/bootstrap.bundle.min.js $V/bootstrap.bundle.min.js
cp node_modules/sortablejs/Sortable.min.js $V/Sortable.min.js
# the Planner's calendar and its repeat rules (loaded only when the Planner opens)
cp node_modules/rrule/dist/es5/rrule.min.js $V/rrule.min.js
cp node_modules/fullcalendar/index.global.min.js $V/fullcalendar.min.js
cp node_modules/@fullcalendar/rrule/index.global.min.js $V/fullcalendar-rrule.min.js
# the PDF maker for reports (loaded only when Download PDF is pressed)
cp node_modules/html2canvas/dist/html2canvas.min.js $V/html2canvas.min.js
cp node_modules/jspdf/dist/jspdf.umd.min.js $V/jspdf.umd.min.js
for w in 400 500 600 700; do cp node_modules/@fontsource/inter/files/inter-latin-$w-normal.woff2 $V/fonts/; done
for w in 600 700; do cp node_modules/@fontsource/newsreader/files/newsreader-latin-$w-normal.woff2 $V/fonts/; done
# the map lines point at files that are not copied; without them the browser asks for nothing extra
sed -i 's#^/\*\# sourceMappingURL=.*\*/$##; s#^//\# sourceMappingURL=.*$##' $V/bootstrap.min.css $V/bootstrap.bundle.min.js $V/rrule.min.js $V/jspdf.umd.min.js $V/html2canvas.min.js
{
  for w in 400 500 600 700; do printf "@font-face{font-family:'Inter';font-style:normal;font-weight:%s;font-display:swap;src:url(fonts/inter-latin-%s-normal.woff2) format('woff2')}\n" $w $w; done
  for w in 600 700; do printf "@font-face{font-family:'Newsreader';font-style:normal;font-weight:%s;font-display:swap;src:url(fonts/newsreader-latin-%s-normal.woff2) format('woff2')}\n" $w $w; done
} > $V/fonts.css
ls -la $V $V/fonts | awk '{print $5, $9}'
