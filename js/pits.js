// What the pit screen shows for each project. A slide is an image, a video or a table built from the project's README.
const table = (head, rows, note = '') => ({ html:
  `<table><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r =>
    `<tr${r.hot ? ' class="hot"' : ''}>${(r.cells || r).map((c, i) => i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`).join('')}</tr>`).join('')}</tbody></table>${note && `<p>${note}</p>`}` });
const hot = (...cells) => ({ hot: true, cells });
const shot = (file, alt) => ({ img: `media/${file}.webp`, alt });

export const PITS = {
  rosetta: { stop: 'p1', title: 'Rosetta', links: [['Code', 'https://github.com/annieshorya/rosetta']], slides: [
    { ...table(['Source', 'Rows in', 'Clean', 'Quarantined'], [
      ['Customers', '5,250', '5,000', '250'], ['Accounts', '6,095', '6,095', '0'],
      ['Invoices', '54,581', '53,510', '1,071'], ['Usage events', '292,698', '288,372', '4,326'],
      hot('Total', '358,624', '352,977', '5,647')]), caption: 'Every row is either clean or quarantined with a reason. The counts match a truth file.' },
    { ...table(['Churn rule', 'Flagged', 'Truly at risk', 'Precision'], [
      ['Usage drop only', '589', '141', '24%'], ['Late payments only', '395', '135', '34%'],
      hot('Both signals', '130', '110', '85%')]), caption: 'Needing both signals gives a short list that is mostly right. It misses about a third of customers at risk.' },
    { ...table(['Before human review', 'Run 1', 'Run 2'], [
      ['Column mappings correct', '31 of 33', '32 of 33'], ['Personal data columns found', '10 of 10', '10 of 10'],
      ['Flagged as personal by mistake', '3', '1']]), caption: 'How often the language model mapped columns correctly. A person approves every mapping.' },
  ] },
  fleet: { stop: 'p2', title: 'Fleet Knowledge Assistant', links: [['Code', 'https://github.com/annieshorya/fleet-knowledge-assistant']], slides: [
    { video: 'media/fleet-demo.mp4', poster: 'media/fleet-1.webp', caption: 'The 90-second demo: cited answers, suggested questions and a partial refusal.' },
    { ...shot('fleet-1', 'The app answers a question about lost work diaries and cites the National Driver Work Diary, page 27.'), caption: 'Each answer cites the document and page it came from.' },
    { ...shot('fleet-2', 'Diagram: documents are split into chunks and stored, then each question finds the four closest chunks and the model answers from those.'), caption: 'How it works, from ten regulator PDFs to a cited answer.' },
  ] },
  fuel: { stop: 'p3', title: 'NSW Fuel Finder', links: [['Open the live dashboard', 'https://nsw-fuel-price-pipeline.streamlit.app/'], ['Code', 'https://github.com/annieshorya/nsw-fuel-price-pipeline']], slides: [
    { ...shot('fuel-1', 'Power BI report with a map of NSW stations, average price by brand and a table of the cheapest stations.'), caption: 'The Power BI report on Snowflake: current prices by station and brand.' },
    { ...shot('fuel-2', 'Power BI report with price changes by weekday and brand, and the average daily price from August to November 2026.'), caption: 'Price history for Premium Unleaded 98, August to November 2026.' },
  ] },
  credit: { stop: 'p4', title: 'Credit Score Classification', links: [['Code', 'https://github.com/annieshorya/credit-score-classification']], slides: [
    { ...table(['Tuned model, tested on', 'Accuracy', 'ROC-AUC'], [
      ['Random rows, customers repeat', '81.5%', '0.930'], hot('Customers never seen', '70.0%', '0.861')]), caption: 'The same model type, tested two ways. The lower number is the honest one.' },
    { ...shot('credit-1', 'Confusion matrix. Correct: Poor 65%, Standard 72%, Good 73%.'), plot: true, caption: 'Results on unseen customers, by true credit band.' },
    { ...shot('credit-2', 'ROC curves. Area under the curve: Poor 0.87, Standard 0.81, Good 0.90.'), plot: true, caption: 'Standard is the hardest band to separate.' },
    { ...shot('credit-3', 'Bar chart of the 12 most important features, led by credit mix and outstanding debt.'), plot: true, caption: 'Credit mix and outstanding debt matter most to the model.' },
  ] },
  worksmart: { stop: 'p5', title: 'WorkSmart AI', links: [['Try the live app', 'https://annieshorya.github.io/worksmart-ai/'], ['Code', 'https://github.com/annieshorya/worksmart-ai']], slides: [
    { ...shot('worksmart-1', 'Step 1: a form describing the task, team and pain points.'), caption: 'Describe a task your team repeats.' },
    { ...shot('worksmart-2', 'Step 2: suggested use cases with the reasons each one fits.'), caption: 'It suggests a use case and says why it fits.' },
    { ...shot('worksmart-3', 'Step 3: today\'s workflow beside the version with AI assistance and human review steps.'), caption: 'The workflow today, beside the new one with human review steps.' },
    { ...shot('worksmart-4', 'Step 4: an editable estimate of hours saved.'), caption: 'Every number in the estimate can be changed. The data shown is fictional.' },
    { ...shot('worksmart-5', 'Step 5: a one-page brief with download buttons.'), caption: 'A one-page brief to download and share.' },
  ] },
  vulnerability: { stop: 'p6', title: 'Vulnerability Assessment Lab', links: [['Code and full report', 'https://github.com/annieshorya/vulnerability-assessment-lab']], slides: [
    { ...table(['Critical finding', 'Where', 'Fix within'], [
      ['Flask running in debug mode', 'Server', '6 hours'], ['Debugger exposed, secret printed', 'Server', '6 hours'],
      ['SQL injection in the signup form', 'Web app', '6 hours'], ['MFA seed disclosed, allows bypass', 'Web app', '6 hours'],
      ['SQL injection reaches the database', 'Database', '6 hours']]), caption: 'The 5 critical findings, on an isolated machine built to be attacked.' },
    { ...table(['Severity', 'Findings', 'Fix window'], [
      hot('Critical', '5', 'Hours'), ['High', '4', '1 to 3 days'], ['Medium', '4', '1 to 2 weeks']]), caption: 'All 13 findings, ranked by how easy they are to exploit and the damage they could do.' },
    { html: '<ol><li>One stray quote mark in the signup form causes an error.</li><li>The debug page shows the raw database query.</li><li>The same page exposes the console and the secret.</li></ol>', caption: 'How one request turned three misconfigurations into a critical risk.' },
  ] },
};
