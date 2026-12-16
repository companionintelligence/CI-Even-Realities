// Simulator fixture. No microphone, account, agent, location or personal data.
import {
  waitForEvenAppBridge, CreateStartUpPageContainer, RebuildPageContainer,
  StartUpPageCreateResult, ImageContainerProperty, ImageRawDataUpdate,
  ImageRawDataUpdateResult, TextContainerProperty, TextContainerUpgrade,
  OsEventTypeList as Event,
} from './sdk.js';

const frames = [
  ['', 'Heading out     1/3', '□  Wallet', 'Next   Work badge'],
  ['', 'Heading out     3/3', 'All set', 'Tap to review'],
  ['       ○  ●  ○', 'Memory    ·    Today', 'Level 2, row B12', 'From Scan    ·    8:10 AM'],
  ['    ◀────', 'Compass', 'Turn left in 80 m', 'West Hall'],
  ['  ━━━───', 'OpenCode    ·    Studio', 'Demo build', 'Running'],
  ['▂▆▄█▇▃▂', 'Qwen    ·    Home', 'Listening', 'G2 mic to Home · Release'],
];
const art = { containerID: 4, containerName: 'ridge', xPosition: 36, yPosition: 94, width: 144, height: 96 };
const bridge = await waitForEvenAppBridge();
let current = -1;

async function show(index) {
  const [mark, ...lines] = frames[index];
  const textObject = lines.map((content, i) => new TextContainerProperty({
    containerID: i + 1, containerName: 'line' + i, xPosition: 208, yPosition: 76 + 48 * i,
    width: 348, height: 38, content, textColor: i === 1 ? 4 : 2, isEventCapture: i === 1 ? 1 : 0,
  }));
  if (mark) textObject.push(new TextContainerProperty({
    containerID: 5, containerName: 'mark', xPosition: 36, yPosition: 124,
    width: 144, height: 38, content: mark, textColor: 3, isEventCapture: 0,
  }));
  const page = {
    containerTotalNum: 4, textObject, imageObject: mark ? [] : [new ImageContainerProperty(art)],
  };
  if (current < 0) {
    const start = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
    if (start !== StartUpPageCreateResult.success) throw Error('startup ' + start);
    const imageData = new Uint8Array(await (await fetch('./ridge.png')).arrayBuffer());
    const sent = await bridge.updateImageRawData(new ImageRawDataUpdate({ ...art, imageData }));
    if (sent !== ImageRawDataUpdateResult.success) throw Error('image ' + sent);
  } else if (!frames[current][0] && mark) {
    if (!await bridge.rebuildPageContainer(new RebuildPageContainer(page))) throw Error('rebuild');
  } else {
    for (const { containerID, containerName, content, textColor } of textObject) {
      const ok = await bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID, containerName, content, textColor }));
      if (!ok) throw Error('text ' + containerID);
    }
  }
  current = index;
  console.log('lens-ready-' + index);
}

let writes = show(0);
bridge.onEvenHubEvent(event => {
  if (event.textEvent?.eventType === Event.SCROLL_BOTTOM_EVENT) {
    writes = writes.then(() => current + 1 < frames.length && show(current + 1));
  }
  if (event.sysEvent?.eventType === Event.DOUBLE_CLICK_EVENT) void bridge.shutDownPageContainer(1);
});
