# Tablero Portafolio Transformación Digital

Lee las épicas de Jira de lunes a viernes a las 6:17 a. m. (centro de México), cifra los datos y publica la página en GitHub Pages. La página solo se abre con la contraseña.

## Instalación

1. Crea un repositorio nuevo en GitHub, por ejemplo `portafolio-td`. Con el plan gratuito, GitHub Pages necesita que sea **público**. No hay riesgo con los datos: nunca se guardan en el repositorio y la página los publica cifrados.
2. En **Settings > Pages > Source**, elige **GitHub Actions**.
3. En **Settings > Secrets and variables > Actions**, crea estos secretos:

| Secreto | Qué poner |
|---|---|
| `JIRAM` | Tu correo de Jira |
| `JAT` | Tu token de API de Jira |
| `CLAVE_TABLERO` | La contraseña del tablero (mínimo 14 caracteres) |
| `METAS` | Opcional. Los datos que no están en Jira, con el formato de abajo |

```
{"cumplimiento": 90, "admitidos": 8250, "tipo_cambio": 18}
```

Usa los valores reales. Si no creas `METAS`, esos datos dicen "Pendiente" y no aparece el botón de USD.

4. Sube los archivos a la rama `main`. La carpeta `.github` también debe subirse.
5. Revisa la pestaña **Actions**. Cuando termine en verde, la dirección aparece en **Settings > Pages**.

## Campos de Jira

El tablero los busca **por nombre**, así que deben llamarse exactamente así:

- Trimestre comprometido (opciones: Q1 FY27, Q2 FY27, Q3 FY27, Q4 FY27)
- Tipo de inversión
- Inversión planeada MXN
- Inversión ejercida MXN
- Valor proyectado MXN
- Valor liberado MXN
- Horas ahorradas
- Flex Capacity MXN
- Validado por Finanzas

Los montos van en pesos completos: 5200000, no 5.2. Mientras un campo no exista o esté vacío, el tablero dice "Pendiente". Si una épica no tiene trimestre comprometido, se usa su fecha fin.

## Mantenimiento

- **Actualizar en el momento:** Actions > Actualizar tablero > Run workflow.
- **Cambiar la contraseña:** edita `CLAVE_TABLERO` y corre el workflow. Hazlo cuando alguien deje de necesitar acceso.
- **Token vencido:** crea uno nuevo en Atlassian y edita `JAT`.
- **Agregar un producto:** agrega su clave y nombre en `PRODUCTOS`, dentro de `publicar.py`.
- **Si deja de actualizarse solo:** GitHub apaga los horarios de los repositorios públicos tras 60 días sin cambios. Entra a Actions y da clic en Enable workflow.

## Cuidado

Nunca escribas el token, la contraseña ni montos dentro de los archivos. Solo van en Secrets y en Jira.
