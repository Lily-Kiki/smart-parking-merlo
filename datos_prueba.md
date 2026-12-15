# Datos de prueba — Smart Parking Merlo

Usuario de prueba para cargar desde la app (http://localhost:8765 → "Crear cuenta").
El email y la patente no pueden repetirse: para volver a cargarlo, primero hay que borrarlo
o usar la variante de la tabla "Para repetir".

## Paso 1 — Cuenta

| Campo      | Valor                      |
|------------|----------------------------|
| Nombre     | María José                 |
| Apellido   | de la Fuente               |
| Email      | mariajose.fuente@gmail.com |
| Celular    | 11 4567-8901               |
| Contraseña | Merlo#2026                 |
| Términos   | ✔ aceptar                  |

## Paso 2 — Vehículo

| Campo        | Valor            |
|--------------|------------------|
| Tipo         | Auto             |
| Patente      | AE 482 KT        |
| Marca        | Volkswagen       |
| Modelo       | Gol Trend        |
| Color        | Gris plata       |
| Discapacidad | ✔ marcar         |
| Credencial   | CUD-20481        |

## Para repetir (otra persona, otro vehículo)

| Campo        | Valor                       |
|--------------|-----------------------------|
| Nombre       | Lucas                       |
| Apellido     | Romero                      |
| Email        | lucas.romero@hotmail.com    |
| Celular      | 11 3344-5566                |
| Contraseña   | Parking!77                  |
| Tipo         | Moto                        |
| Patente      | A 345 FGH                   |
| Marca        | Honda                       |
| Modelo       | Wave                        |
| Color        | Rojo                        |
| Discapacidad | sin marcar                  |

## Casos para ver las validaciones (deberían dar error)

| Campo      | Valor a probar | Error esperado                                   |
|------------|----------------|--------------------------------------------------|
| Nombre     | Li             | Entre 3 y 30 letras                              |
| Nombre     | Juan123        | Los números no se pueden escribir                |
| Celular    | 15 4567-8901   | Sin el 0 ni el 15                                |
| Contraseña | merlo2026      | Le falta una mayúscula y un símbolo              |
| Patente    | AE482KT (Moto) | Formato de moto: A 123 BCD o 123 ABC             |
| Marca      | Zanella (Auto) | Esa marca no figura para auto                    |
| Modelo     | Fiat + Corolla | Ese modelo no corresponde a Fiat                 |
| Color      | Gr1s           | Solo letras                                      |
