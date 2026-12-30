// The sample of docs/adapter.md: the document comes from the server of the page, and a save is a download.
globalThis.spdx3tohtmlAdapter = {
	apiVersion: 1,
	name: 'Yocto sample',
	async load({ signal }) {
		const response = await fetch('data/yocto-5.2-core-image-minimal-dev.spdx.json', { signal });
		if (!response.ok) throw new Error(`The sample data answered ${response.status}`);
		return { text: await response.text(), title: 'core-image-minimal-dev' };
	},
	async save({ text, title }) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type: 'application/ld+json' }));
		link.download = `${title}.${new Date().toISOString().slice(0, 10)}.spdx.json`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	},
};
