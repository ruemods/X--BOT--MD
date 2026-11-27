const {
	Sparky,
	installExternalPlugins,
	externalPlugins
} = require('../lib');
const { fetchPluginCode, extractPluginName } = require('./pluginsCore/pluginInstaller');
const fs = require('fs');
const path = require('path');

Sparky({
	name: 'plugin',
	fromMe: true,
	category: 'sudo',
	desc: 'Install external plugins.'
}, async ({
	m,
	args
}) => {
	args = args || m?.quoted?.text || '';
	const trimmed = args.trim();

	// Support .plugin list
	if (trimmed.toLowerCase() === 'list') {
		const plugins = await externalPlugins.findAll();
		if (!plugins || plugins.length < 1) {
			return await m.reply("_No external plugins installed_");
		}
		const message = plugins.map((plugin, index) => {
			const pName = plugin.name || plugin.dataValues?.name;
			const pUrl = plugin.url || plugin.dataValues?.url;
			return `_${index + 1}. ${pName}: ${pUrl}_`;
		}).join("\n");
		return await m.reply(message);
	}

	if (!trimmed) {
		return await m.reply('_Send a plugin URL to install._\n_Example: .plugin https://gist.github.com/... or https://github.com/..._');
	}

	const rawUrls = (trimmed.match(/https?:\/\/[^\s]+/g) || []);
	if (!rawUrls.length) {
		return await m.reply('_Invalid url. Provide a valid plugin URL._');
	}
	
	const installed = [];
	for (const rawUrl of rawUrls) {
		try {
			const code = await fetchPluginCode(rawUrl);
			if (!code || typeof code !== 'string' || code.trim().startsWith('<')) {
				return await m.reply(`_Failed to retrieve valid JavaScript code from:_\n${rawUrl}`);
			}

			const name = extractPluginName(code, rawUrl);
			const filePath = `${__dirname}/${name}.js`;
			fs.writeFileSync(filePath, code);

			try {
				if (require.cache[require.resolve(`./${name}`)]) {
					delete require.cache[require.resolve(`./${name}`)];
				}
				require(`./${name}`);
				await installExternalPlugins(rawUrl, name);
				installed.push(name);
			} catch (err) {
				try { fs.unlinkSync(filePath); } catch {}
				console.error(`Invalid plugin (${name}):`, err.message);
				return await m.reply(`_Error loading plugin '${name}':_\n\`\`\`${err.message}\`\`\``);
			}
		} catch (err) {
			console.error(`Failed to install plugin from (${rawUrl}):`, err.message);
			return await m.reply(`_Failed to install plugin: ${err.message}_`);
		}
	}
	return await m.reply(installed.length ? `_New plugin installed: ${installed.join(', ')}_` : '_No plugins installed._');
});

Sparky({
	name: 'remove',
	fromMe: true,
	category: 'sudo',
	desc: 'Remove external plugins.'
}, async ({
	m,
	args
}) => {
	if (!args) return m.reply("_Enter the plugin name to remove, or use 'all' to remove all plugins._");
	const target = args.trim();
	const plugins = target.toLowerCase() === 'all'
		? await externalPlugins.findAll()
		: await externalPlugins.findAll({ where: { name: target } });

	if (!plugins || !plugins.length) {
		return m.reply(target.toLowerCase() === 'all' ? "_No plugins found to remove._" : `_Plugin '${target}' not found._`);
	}

	const uninstalled = [];
	for (const plugin of plugins) {
		const pluginName = plugin.name || plugin.dataValues?.name;
		try {
			const filePath = `${__dirname}/${pluginName}.js`;
			if (fs.existsSync(filePath)) {
				try { delete require.cache[require.resolve(filePath)]; } catch {}
				fs.unlinkSync(filePath);
			}
			if (typeof plugin.deleteOne === 'function') {
				await plugin.deleteOne();
			} else if (typeof plugin.destroy === 'function') {
				await plugin.destroy();
			}
			uninstalled.push(pluginName);
		} catch (err) {
			console.error(`Failed to remove plugin '${pluginName}':`, err.message);
		}
	}
	return await m.reply(uninstalled.length ? `_Plugins uninstalled: ${uninstalled.join(', ')}_` : "_No plugins were uninstalled._");
});

Sparky({
	name: 'plugins',
	fromMe: true,
	category: 'sudo',
	desc: 'Lists all installed external plugins'
}, async ({
	m
}) => {
	const plugins = await externalPlugins.findAll();
	if (!plugins || plugins.length < 1) {
		return await m.reply("_No external plugins installed_");
	}
	const message = plugins.map((plugin, index) => {
		const pName = plugin.name || plugin.dataValues?.name;
		const pUrl = plugin.url || plugin.dataValues?.url;
		return `_${index + 1}. ${pName}: ${pUrl}_`;
	}).join("\n");
	return await m.reply(message);
});
