ALTER TABLE `Usuario`
    ADD COLUMN `cnpj` VARCHAR(14) NULL,
    ADD COLUMN `descricaoMei` VARCHAR(255) NULL,
    ADD COLUMN `valorTransporte` DECIMAL(12, 2) NULL;
