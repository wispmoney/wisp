import type {RewriteRules} from './rules';

export const AWKWARD_WORDS = [
	'saldo',
	'total',
	'umsatz',
	'betrag',
	'pending',
	'balance',
	'gebucht',
	'umbuchung',
	'vorgemerkt',
	'kontostand',
	'zwischensumme',
];

const words = (list: string) => list.split(' ');

export const NAME_WORDS: Record<RewriteRules['language'], readonly string[]> = {
	de: words(
		'udo ute jan kai lena emil jonas petra heike bernd ulrich sabine gerrit annika torsten henrike friedrich ' +
			'theodora lindner behrens krueger hartwig seifert petersen lindemann winkelmann kuehn brandt lorenz ' +
			'hof laden markt garten druck technik handel schuhe moebel buecher blumen fahrrad werkstatt ' +
			'baeckerei gaertnerei apotheke schreinerei elektronik kaffeehaus altstadt neudorf bergheim',
	),
	en: words(
		'amy ben ciara aoife niamh sean declan eoin sinead padraig kathleen fionnuala walsh byrne kelly doyle ' +
			'gallagher fitzgerald mcloughlin cafe books garage florist bakery hardware pharmacy bicycles ' +
			'carpentry harbour village orchard meadow crossroads',
	),
	fr: words(
		'luc eva remy lea paul claire julien sophie camille mathieu bertrand florence valentine maxence ' +
			'durand moreau lambert fournier chevalier marchand delattre rousselle gauthier beaumont ' +
			'cafe bois fleur maison jardin librairie boulangerie epicerie pressing atelier menuiserie garage lune',
	),
	it: words(
		'ugo ada leo gino anna luca elena marta silvia matteo claudia tommaso lorenzo giuliana federica beatrice ' +
			'riva greco fabbri bruno marini galli ferrara rinaldi lombardi santoro martinelli pellegrini ' +
			'bar casa fiori forno libri panificio ferramenta farmacia libreria officina trattoria profumeria ' +
			'giardino mercato borgo piazza villa ponte',
	),
	nl: words(
		'jan bas eva lotte sanne joris pieter marijke hendrik annelies willemijn bakker visser jansen mulder ' +
			'dekker vermeer hofstra dijkstra verhoeven hoekstra zonneveld ' +
			'winkel fietsen bloemen kaashuis boekhandel slagerij timmerwerk drukkerij molen dorp veld haven',
	),
	pl: words(
		'ewa jan ola anna piotr marta tomasz wojciech agnieszka malgorzata katarzyna stanislaw nowak zielinska ' +
			'kaminski lewandowska szymanski wojciechowski sklep kawa piekarnia kwiaciarnia ksiegarnia rowery ' +
			'apteka warsztat ogrod rynek miasto przystan',
	),
	sv: words(
		'bo ulf eva lars anna karin sofia gustav birgitta margareta fredrik lindberg nystrom hellstrom ' +
			'bergman sandberg ekdahl holmgren soderberg ' +
			'kiosk livs bageri blommor bokhandel cykel verkstad smedja trappan torget hamnen',
	),
};
