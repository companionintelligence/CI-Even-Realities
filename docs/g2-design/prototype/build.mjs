// Makes a portable, network-free proof. No server, plug-in permissions or build credentials.
import { readFileSync, writeFileSync } from 'node:fs';
const bytes = (name) => readFileSync(new URL(name, import.meta.url));
const read = (name) => bytes(name).toString();
const uri = (name, type) => 'data:' + type + ';base64,' + bytes(name).toString('base64');
const font = '../../../ci-glasses-app/node_modules/@fontsource-variable/manrope/';
const style = read('study.css')
  .replace(
    font + 'files/manrope-latin-wght-normal.woff2',
    uri(font + 'files/manrope-latin-wght-normal.woff2', 'font/woff2'),
  )
  .replace('ridge.png', uri('ridge.png', 'image/png'))
  .replace(
    '../../../ci-glasses-app/src/glasses/orbit.png',
    uri('../../../ci-glasses-app/src/glasses/orbit.png', 'image/png'),
  );
const html = read('index.html')
  .replace(
    '<link rel="stylesheet" href="study.css">',
    () => '<style>/* ' + read(font + 'LICENSE') + ' */\n' + style + '</style>',
  )
  .replace('<script src="study.js"></script>', () => '<script>\n' + read('study.js') + '\n</script>');
if (!process.argv[2]) throw Error('Choose an output HTML file');
writeFileSync(process.argv[2], html);
