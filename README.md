# Smart Parking Merlo — prototipo funcional

Prototipo mínimo de la app para la materia Ingeniería en Software II (ISFT N.º 177).
Tiene validaciones en todos los campos y una base de datos real.

- **Backend:** Python + FastAPI
- **Base de datos:** SQLite (archivo `datos/smart_parking.db`, se crea solo)
- **Frontend:** HTML + JavaScript (Preact), con el mismo diseño del prototipo
- **Puerto:** 8765 (no usa el 8000)

## Cómo iniciarlo en Ubuntu / WSL

1. Instalar Python y venv (solo la primera vez):

   ```bash
   sudo apt update
   sudo apt install -y python3 python3-venv
   ```

2. Descomprimir el proyecto y entrar a la carpeta:

   ```bash
   unzip smart-parking-merlo.zip
   cd smart-parking-merlo
   ```

3. Iniciar:

   ```bash
   ./run.sh
   ```

   La primera vez crea el entorno `.venv` e instala lo necesario.

4. Abrir en el navegador de Windows: **http://localhost:8765**

Para usar otro puerto: `PORT=9000 ./run.sh`
Para cortar el servidor: `Ctrl + C`

Para ver todas las rutas de la API (Swagger): **http://localhost:8765/docs**

## Usuarios

- **Conductor:** se crea desde la app con "Crear cuenta".
- **Conductor de demostración (ya cargado, con un auto y una moto):**
  - email: `demo@smartparking.com`
  - contraseña: `Demo#2026`
- **Inspector (ya cargado):**
  - email: `inspector@merlo.gob.ar`
  - contraseña: `Inspector2026`

## Qué se puede probar

1. **Registro con validaciones:** nombre y apellido, email, celular de 10 números, contraseña de 8+ con letras y números. El checkbox de términos es obligatorio.
2. **Vehículo:** patente con formato Mercosur o anterior (auto y moto tienen formatos distintos), marca y modelo, color. Si se marca el checkbox de credencial de discapacidad, el número de credencial pasa a ser obligatorio.
3. **Mapa real:** mapa de OpenStreetMap (librería Leaflet) con 185 lugares ubicados sobre las calles reales del centro de Merlo
   (Libertad, Juncal, Av. del Libertador, Sarandí, Suipacha, Riobamba, Maipú y Chacabuco). Se actualiza cada 4 segundos.
   - **Ubicación:** el navegador pide permiso para usar el GPS; las distancias son en metros reales.
     Si no hay permiso o estás a más de 3 km de Merlo, se usa una ubicación simulada en el centro: para moverse, **mantener apretado el mapa** en el celular o hacer clic en la computadora.
   - Se puede elegir un lugar tocando un punto verde, y **"Cómo llegar"** abre el recorrido en Google Maps.
   - Lo que sigue siendo simulado: cada 8 segundos el servidor cambia algunos lugares solo (como si llegaran o se fueran otros autos).
   - Con el GPS activo, tocar el mapa no mueve tu ubicación. El panel de abajo se achica con **"Ver mapa"** para ver el mapa entero.
   - El mapa necesita internet. En `localhost` el GPS funciona; desde un celular hace falta HTTPS.
4. **Elegir un lugar → "Ya estacioné" → "Me voy: liberar lugar"** (+10 puntos).
5. **Reportar** un lugar libre u ocupado. No se puede reportar el mismo lugar dos veces en 5 minutos.
   Mientras la simulación está activa, el reporte se valida solo a los 15 segundos comparándolo con el sensor del lugar
   (+5 si coincide, −2 si no) y la app avisa los puntos. Con `SP_SIMULAR=0` lo valida el inspector.
6. **Inspector:** entra con su usuario, ve los reportes pendientes y los aprueba (+5 al conductor) o los rechaza (−2).
7. **Puntos:** total, nivel e historial.
8. **Olvidé mi contraseña:** desde "Iniciar sesión". Se pide el email y se genera un código de 6 números que vence en 10 minutos
   (como el prototipo no manda emails, el código se muestra en pantalla como "email simulado"). Hay 5 intentos por código.
   La contraseña nueva tiene las mismas reglas que el registro.
9. **Mis vehículos** (pestaña "Vehículos"): agregar hasta 5, elegir con cuál se maneja ("Usar este") y eliminar.
   No se puede eliminar el único vehículo, ni cambiar o eliminar el que está estacionado.

Las validaciones están dos veces: en el navegador (`static/validaciones.js`), para mostrar el error al instante, y en el servidor (`app/validaciones.py`), que es la que vale aunque alguien se saltee la pantalla.

## Estructura

```
app/
  main.py             rutas de la API
  db.py               tablas de la base, migración y datos iniciales
  validaciones.py     reglas de cada campo
  lugares_semilla.json  los 185 lugares del mapa (se cargan en la base la primera vez)
  catalogo_semilla.json marcas y modelos (se cargan en la base la primera vez)
static/
  index.html, app.js, estilos.css, validaciones.js
  mapa.svg            el mapa de Merlo Centro
datos/                acá se guarda la base SQLite
```

## Base de datos (normalizada en 3FN)

Cada dato se guarda una sola vez y depende solo de la clave de su tabla:

| Tabla | Qué guarda |
|---|---|
| `usuarios` | conductores e inspectores |
| `tipos_vehiculo`, `marcas`, `modelos` | catálogo de vehículos. Cada modelo tiene su marca y su tipo |
| `colores` | colores cargados por los usuarios (se agregan solos la primera vez que alguien escribe uno) |
| `vehiculos` | patente, `modelo_id`, `color_id` y credencial de discapacidad. La marca y el tipo salen del modelo |
| `calles`, `lugares` | cada lugar guarda `calle_id` y sus coordenadas |
| `estacionamientos` | `vehiculo_id` y `lugar_id`. El conductor sale del vehículo |
| `reportes` | reportes de lugares, con el inspector que los revisó |
| `motivos_puntos`, `puntos` | cada movimiento guarda `motivo_id`; cuánto vale cada motivo está en `motivos_puntos` |
| `codigos_recuperacion`, `sesiones` | códigos de "Olvidé mi contraseña" y sesiones abiertas |

Decisiones de diseño:
- **"Tiene credencial de discapacidad"** no se guarda aparte: es `credencial IS NOT NULL`.
- **Borrado lógico de vehículos:** al eliminar uno se marca `eliminado = 1`, para no perder su historial de estacionamientos.
  Un índice único parcial impide repetir una patente entre los vehículos vigentes; otro asegura un solo vehículo activo por usuario.
- **`lugares.libre`** es lo que informa el sensor de cada lugar (en el prototipo, la simulación), no un dato calculado.
- Las vistas **`v_vehiculos`** y **`v_lugares`** juntan los datos para leerlos cómodos (no guardan nada).
- Una base de la versión anterior se convierte sola al nuevo esquema al iniciar, sin perder datos.

```mermaid
erDiagram
    usuarios ||--o{ vehiculos : tiene
    usuarios ||--o{ reportes : hace
    usuarios ||--o{ puntos : suma
    usuarios ||--o{ sesiones : abre
    usuarios ||--o{ codigos_recuperacion : pide
    tipos_vehiculo ||--o{ modelos : clasifica
    marcas ||--o{ modelos : fabrica
    modelos ||--o{ vehiculos : es
    colores ||--o{ vehiculos : pinta
    vehiculos ||--o{ estacionamientos : ocupa
    calles ||--o{ lugares : contiene
    lugares ||--o{ estacionamientos : en
    lugares ||--o{ reportes : sobre
    motivos_puntos ||--o{ puntos : por
```

Para ver la base por dentro:

```bash
sudo apt install -y sqlite3
sqlite3 datos/smart_parking.db ".tables"
sqlite3 datos/smart_parking.db "SELECT * FROM usuarios;"
sqlite3 datos/smart_parking.db "SELECT * FROM v_vehiculos;"
```

Para empezar de cero, borrar `datos/smart_parking.db` y volver a iniciar.

## Opciones

- `PORT=9000 ./run.sh` — otro puerto
- `SP_SIMULAR=0 ./run.sh` — apaga la simulación de otros autos
- `SP_DB=/ruta/otra.db ./run.sh` — usa otro archivo de base de datos
