import {MigrationInterface, QueryRunner} from 'typeorm';

/** The colours in the order new tags took them when this ran, kept here so a later palette change can't alter it. */
const COLORS = ['blue', 'orange', 'teal', 'pink', 'green', 'violet', 'amber', 'sky'];

/** Each tag's colour. Existing tags take the colours in palette order by creation, per owner. */
export class AddTagColors20261207100000 implements MigrationInterface {
	name = 'AddTagColors20261207100000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('tags')) || (await queryRunner.hasColumn('tags', 'color'))) return;
		// The default lets the previous API image, which inserts no colour, still create tags after this runs.
		await queryRunner.query(`ALTER TABLE "tags" ADD COLUMN "color" varchar(16) NOT NULL DEFAULT 'blue'`);
		await queryRunner.query(
			`UPDATE "tags" tag SET "color" = ($1::text[])[ordered.position % cardinality($1::text[]) + 1]
			FROM (
				SELECT "id", ROW_NUMBER() OVER (PARTITION BY "accountId" ORDER BY "createdAt", "id") - 1 AS position
				FROM "tags"
			) ordered
			WHERE ordered."id" = tag."id"`,
			[COLORS],
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasColumn('tags', 'color'))
			await queryRunner.query(`ALTER TABLE "tags" DROP COLUMN "color"`);
	}
}
