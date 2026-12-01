exports.config = { transaction: false }

exports.up = async db => {
  const [columns] = await db.raw("SHOW COLUMNS FROM guide_processes LIKE 'created_by'")
  if (columns[0]?.Null === 'NO') {
    await db.raw('ALTER TABLE guide_processes MODIFY created_by INT UNSIGNED NULL')
  }
}

exports.down = async () => {} // Keep treatments created without a staff account.
