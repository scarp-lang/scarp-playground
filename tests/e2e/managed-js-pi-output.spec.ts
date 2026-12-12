import { expect, test } from '@playwright/test';

test.skip(process.env.SCARP_TEST_JSPI !== '1', 'Requires the optional exact JSPI WASM artifact.');

test('optional managed JSPI preserves the live prefix and saves exact output to a real browser file', async ({ page }) => {
  await page.addInitScript(() => {
    // Substitute only platform selection, never createWritable/write/close.
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        if (!navigator.userActivation.isActive) throw Error('Lost the user gesture');
        return (await navigator.storage.getDirectory()).getFileHandle('live-result.txt', { create: true });
      },
    });
  });
  const glyph = 'नमस्ते🧪';
  const source = `write("prefix"); eprint("⚠"); bind chunk = text_repeat("${glyph}", 32);
    repeat 1800 as n { print(chunk); } print("done");`;
  await page.goto('./#code=' + encodeURIComponent(source));
  await page.getByText('Output management', { exact: true }).click();
  const start = page.getByRole('button', { name: 'Run with output choices' });
  await expect(start).toBeEnabled({ timeout: 15_000 });
  await start.click();
  await expect(page.locator('.output-management')).toContainText('Paused before the next output statement', { timeout: 20_000 });
  await expect(page.locator('.output-management')).not.toContainText('Saved');
  await page.getByRole('button', { name: 'Generate & Download TXT' }).click();
  await expect(page.locator('.output-management')).toContainText('Saved 1269015 UTF-8 bytes', { timeout: 20_000 });
  const receipt = await page.evaluate(async ({ glyph }) => {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle('live-result.txt')).getFile();
    const encoder = new TextEncoder();
    const prefix = encoder.encode('prefix⚠\n');
    const body = encoder.encode(glyph.repeat(32) + '\n');
    const suffix = encoder.encode('done\n');
    const total = prefix.length + body.length * 1800 + suffix.length;
    let count = 0, wrong = 0;
    const reader = file.stream().getReader();
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      for (const byte of next.value) {
        const wanted = count < prefix.length ? prefix[count] :
          count < total - suffix.length ? body[(count - prefix.length) % body.length] : suffix[count - total + suffix.length];
        if (byte !== wanted) wrong++;
        count++;
      }
    }
    await root.removeEntry('live-result.txt');
    return { count, wrong, isolated: crossOriginIsolated };
  }, { glyph });
  expect(receipt).toEqual({ count: 1269015, wrong: 0, isolated: false });
});

test('optional managed JSPI limited preview explicitly stops without claiming complete output', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: () => { throw Error('No picker expected'); } });
  });
  await page.goto('./#code=' + encodeURIComponent('print("prefix"); repeat 1000 as n { print("x"); }'));
  await page.getByText('Output management', { exact: true }).click();
  await page.getByRole('button', { name: 'Run with output choices' }).click();
  await expect(page.locator('.output-management')).toContainText('Paused before the next output statement');
  await page.getByRole('button', { name: 'Keep limited preview' }).click();
  await expect(page.locator('.output-management')).toContainText('this is not complete output');
  await expect(page.locator('.output-management pre')).toContainText('prefix');
  await expect(page.locator('.output-management')).not.toContainText('Saved');
});

test('optional managed JSPI writes and independently verifies one million sequential lines', async ({ page }) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        if (!navigator.userActivation.isActive) throw Error('Lost the user gesture');
        return (await navigator.storage.getDirectory()).getFileHandle('million-lines.txt', { create: true });
      },
    });
  });
  const source = 'var i = 1; while i <= 1000000 { print(i); i += 1; }';
  await page.goto('./#code=' + encodeURIComponent(source));
  await page.getByText('Output management', { exact: true }).click();
  await page.getByRole('button', { name: 'Run with output choices' }).click();
  await expect(page.locator('.output-management')).toContainText('Paused before the next output statement');
  await page.getByRole('button', { name: 'Generate & Download TXT' }).click();
  await expect(page.locator('.output-management')).toContainText('Saved 6888896 UTF-8 bytes', { timeout: 40_000 });
  const receipt = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const file = await (await dir.getFileHandle('million-lines.txt')).getFile();
    const reader = file.stream().pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader();
    let line = 0, mismatches = 0, tail = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (tail + value).split('\n');
      tail = lines.pop()!;
      for (const text of lines) {
        if (text !== String(++line)) mismatches++;
      }
    }
    await dir.removeEntry('million-lines.txt');
    return { bytes: file.size, line, mismatches, tail };
  });
  expect(receipt).toEqual({ bytes: 6888896, line: 1000000, mismatches: 0, tail: '' });
});

test('denied native selection keeps the same run paused and may be cancelled', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: () => Promise.reject(new DOMException('declined', 'NotAllowedError')),
    });
  });
  await page.goto('./#code=' + encodeURIComponent('print("prefix"); repeat 1000 as n { print("x"); }'));
  await page.getByText('Output management', { exact: true }).click();
  await page.getByRole('button', { name: 'Run with output choices' }).click();
  await expect(page.locator('.output-management')).toContainText('Paused before the next output statement');
  await page.getByRole('button', { name: 'Generate & Download TXT' }).click();
  await expect(page.locator('.notice')).toContainText('still paused');
  await page.getByRole('button', { name: 'Cancel live output' }).click();
  await expect(page.locator('.output-management')).toContainText('No complete output file was confirmed');
});

test('8 MiB limit aborts a real browser file replacement and keeps original bytes', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () => {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle('quota-protected.txt', { create: true });
        const prior = await handle.createWritable();
        await prior.write('original\n');
        await prior.close();
        return handle;
      },
    });
  });
  await page.goto('./#code=' + encodeURIComponent('bind chunk = text_repeat("x",32767); repeat 300 as n { print(chunk); }'));
  await page.getByText('Output management', { exact: true }).click();
  await page.getByRole('button', { name: 'Run with output choices' }).click();
  await expect(page.locator('.output-management')).toContainText('Paused before the next output statement');
  await page.getByRole('button', { name: 'Generate & Download TXT' }).click();
  await expect(page.locator('.output-management')).toContainText('Output limit reached.');
  expect(await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle('quota-protected.txt')).getFile();
    const content = await file.text();
    await root.removeEntry('quota-protected.txt');
    return content;
  })).toBe('original\n');
});
