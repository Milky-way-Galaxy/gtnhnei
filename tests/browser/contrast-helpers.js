// Measure rendered text against its composited ancestor backgrounds. This is
// deliberately a browser-side measurement: root aliases and translucent
// selected/hover surfaces cannot be checked reliably from source hex values.
export async function measureTextContrast(locator, pseudo = null) {
  return locator.evaluate((element, pseudoElement) => {
    function color(value) {
      const matches = value.match(/[\d.]+/g);
      const parts = matches ? matches.map(Number) : [];
      return [parts[0] || 0, parts[1] || 0, parts[2] || 0, parts.length > 3 ? parts[3] : 1];
    }
    function over(foreground, background) {
      const alpha = foreground[3] + background[3] * (1 - foreground[3]);
      if (!alpha) return [0, 0, 0, 0];
      return [
        (foreground[0] * foreground[3] + background[0] * background[3] * (1 - foreground[3])) / alpha,
        (foreground[1] * foreground[3] + background[1] * background[3] * (1 - foreground[3])) / alpha,
        (foreground[2] * foreground[3] + background[2] * background[3] * (1 - foreground[3])) / alpha,
        alpha
      ];
    }
    function luminance(rgb) {
      const linear = rgb.slice(0, 3).map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }
    const chain = [];
    for (let node = element; node; node = node.parentElement) chain.unshift(node);
    let background = [255, 255, 255, 1];
    for (const node of chain) background = over(color(getComputedStyle(node).backgroundColor), background);
    const style = getComputedStyle(element, pseudoElement);
    const foreground = over(color(style.color), background);
    const first = luminance(foreground), second = luminance(background);
    return {
      ratio: (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05),
      foreground: style.color,
      background: `rgb(${background.slice(0, 3).map(Math.round).join(", ")})`,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      textShadow: style.textShadow
    };
  }, pseudo);
}
