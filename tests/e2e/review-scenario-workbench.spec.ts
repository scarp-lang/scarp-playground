import { expect, test, type Page } from '@playwright/test';

function workspace(main: string) {
  return {
    format: 'scarp-playground-workspace',
    version: 1,
    workspace: { entry: 'main.srp', files: {'main.srp': main} },
    activeFile: 'main.srp',
  };
}

function projectLink(main: string) {
  return './#project=' + encodeURIComponent(JSON.stringify(workspace(main)));
}

function inputFile(name: string, payload: unknown) {
  return {name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload),'utf8')};
}

async function openCommand(page: Page, title: string) {
  await page.getByRole('button',{name:'Commands',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'Command palette'});
  await menu.getByRole('combobox',{name:'Search commands'}).fill(title);
  await menu.getByRole('option',{name:new RegExp(title)}).click();
}

test('previewing and undoing a source review never runs or loses the original source',async({page})=>{
  await page.goto(projectLink('print(7);\n'));
  await openCommand(page,'Review workspace changes');
  const panel=page.getByRole('region',{name:'Review a workspace change'});
  await panel.getByLabel('Open a local change review JSON').setInputFiles(inputFile('review.json',{
    format:'scarp-playground-change-review',version:1,title:'Change the sample',
    note:'',baseEntry:'main.srp',proposedEntry:'main.srp',
    changes:[{path:'main.srp',before:'print(7);\n',after:'print(11);\n'}],
  }));
  await panel.getByRole('button',{name:'Preview selected result'}).click();
  await expect(panel.getByRole('region',{name:'Selected review result'})).toContainText('1 source file(s) change.');
  await expect(page.locator('.stdout')).not.toContainText('11');
  page.once('dialog',dialog=>void dialog.accept());
  await panel.getByRole('button',{name:'Apply reviewed changes'}).click();
  await expect(panel).toContainText('Applied a reviewed change set.');
  await page.getByRole('button',{name:'Run code'}).click();
  await expect(page.locator('.stdout')).toHaveText('11\n',{timeout:30_000});
  await page.getByRole('button',{name:'Undo bulk change'}).click();
  await page.getByRole('button',{name:'Run code'}).click();
  await expect(page.locator('.stdout')).toHaveText('7\n',{timeout:30_000});
});

test('Scenario Lab compares two official worker runs and leaves the current source untouched',async({page})=>{
  await page.goto(projectLink('print(3);\n'));
  await openCommand(page,'Open Scenario Lab');
  const panel=page.getByRole('region',{name:'Compare two Scarp workspace revisions'});
  await panel.getByLabel('Open portable source workspace').setInputFiles(inputFile('baseline.json',workspace('print(2);\n')));
  await expect(panel).toContainText('Imported portable workspace');
  await panel.getByRole('button',{name:'Compare selected cases'}).click();
  const report=panel.getByRole('region',{name:'Comparison results'});
  await expect(report).toContainText('1 changed',{timeout:45_000});
  await report.getByRole('button',{name:'diff',exact:true}).click();
  await expect(report.getByRole('region',{name:'Output excerpt differences'})).toContainText('baseline and');
  await page.getByRole('button',{name:'Run code'}).click();
  await expect(page.locator('.stdout')).toHaveText('3\n',{timeout:30_000});
});
