// The adapter of the original documents: the browser of the reader loads each document from its publisher.
// originals.json, which scripts/gen-examples.mjs writes, lists them. The address of the page names one: originals.en.html?sample=xen
globalThis.spdx3tohtmlAdapter = {
	apiVersion: 1,
	name: 'Original document',
	async load({ signal }) {
		const get = async (url) => {
			const response = await fetch(url, { signal });
			if (!response.ok) throw new Error(`${new URL(response.url).host} answered ${response.status}`);
			return response;
		};
		const samples = await (await get('originals.json')).json();
		const id = new URLSearchParams(location.search).get('sample');
		const sample = samples.find((one) => one.id === id);
		if (!sample) throw new Error(`Add ?sample= and one of these names to the address of the page: ${samples.map((one) => one.id).join(', ')}`);
		return { text: await (await get(sample.url)).text(), title: sample.title };
	},
};
