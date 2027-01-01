// The sample of docs/integration/adapter.md: the document comes from the server of the page, and a save is a download.
// The server must send the .gz file without Content-Encoding, as GitHub Pages does.
globalThis.spdx3tohtmlAdapter = {
	apiVersion: 1,
	name: 'AGL sample',
	async load({ signal }) {
		const response = await fetch('data/agl-ivi-demo-flutter-qemux86-64.spdx.json.gz', { signal });
		if (!response.ok) throw new Error(`The sample data answered ${response.status}`);
		const document = response.body.pipeThrough(new DecompressionStream('gzip'));
		return { text: await new Response(document).text(), title: 'agl-ivi-demo-flutter' };
	},
	async save({ text, title }) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type: 'application/ld+json' }));
		link.download = `${title}.${new Date().toISOString().slice(0, 10)}.spdx.json`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	},
};
