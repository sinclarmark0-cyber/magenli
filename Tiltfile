# Run `tilt up` after completing the Docker quickstart setup in README.md.
docker_compose('./docker-compose.dev.yml')

dc_resource(
    'caddy-dev',
    labels=['proxy'],
    links=[link('http://localhost:8080', 'App')],
)

dc_resource(
    'backend-dev',
    labels=['app'],
    links=[
        link('http://localhost:3001', 'Backend API'),
        link('http://localhost:9229', 'Node Debugger'),
    ],
)

dc_resource(
    'worker-dev',
    labels=['app'],
)

dc_resource(
    'frontend-dev',
    labels=['app'],
    links=[link('http://localhost:5173', 'Vite Dev Server')],
)

